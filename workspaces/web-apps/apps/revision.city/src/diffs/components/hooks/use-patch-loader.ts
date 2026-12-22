import {
  areSelectionsEqual,
  type CodeViewItem,
  type CodeViewLineSelection,
  processFile,
} from '@pierre/diffs'
import {useStableCallback} from '@pierre/diffs/react'
import {useSelector, useStore} from '@xstate/store-react'
import {type RefObject, useCallback, useEffect, useRef, useState} from 'react'
import * as z from 'zod'

import {CODE_VIEW_BATCH_COUNT, getInitialBatchSize} from '@/diffs/lib/constants'
import {
  appendFileDiffToDiffsData,
  buildDiffsData,
  createDiffsDataAccumulator,
  type DiffsItemIdRename,
  snapshotDiffsTreeSource,
  takePendingDiffsItems,
} from '@/diffs/lib/diffs-data-accumulator'
import {getPatchTreePathPrefix} from '@/diffs/lib/git-patch-metadata'
import {type GitHubAccessRemedy, parseGitHubAccessRemedy} from '@/diffs/lib/github-access-remedy'
import {isDiffItem} from '@/diffs/lib/is-diff-item'
import {
  type DiffsLineHashTarget,
  formatDiffsLineHash,
  parseDiffsLineHash,
} from '@/diffs/lib/line-hash'
import {isNullish} from '@/diffs/lib/nullish'
import {createGrammarPreloader} from '@/diffs/lib/preload-grammars'
import {getStreamedPatchMetadata, streamGitPatchFiles} from '@/diffs/lib/stream-git-patch-files'
import type {
  CommentMetadata,
  DiffsCommentFileByItemId,
  DiffsFileTreeSource,
  DiffsSavedCommentItem,
  DiffsStats,
  DiffsViewerHandle,
  ViewerLoadState,
} from '@/diffs/lib/types'
import {getPublishPhase, patchLoadLogic} from '@/diffs/state/patch-load-store'
import {type SavedCommentsStore, savedCommentsLogic} from '@/diffs/state/saved-comments-store'
import type {ViewSettingsStore} from '@/diffs/state/view-settings-store'

const STREAM_PUBLISH_INTERVAL_MS = 100
const STREAM_INITIAL_PUBLISH_INTERVAL_MS = 500
const STREAM_WORK_BUDGET_MS = 8
const STREAM_TREE_PUBLISH_FILE_BATCH_SIZE = 1_000
const STREAM_TREE_PUBLISH_INTERVAL_MS = 1_000
const GENERIC_PATCH_LOAD_ERROR_MESSAGE = 'We couldn’t load that diff. Check the URL and try again.'

interface UsePatchLoaderOptions {
  domain?: string
  onLoadStart: () => void
  path: string
  viewerRef: RefObject<DiffsViewerHandle | null>
  viewSettingsStore: ViewSettingsStore
}

interface UsePatchLoaderResult {
  // Every item of the loaded diff, set once the load ends. `initialItems` can
  // hold only the first streamed batch, because later batches go straight to
  // the mounted viewer.
  allItems: readonly CodeViewItem<CommentMetadata>[]
  applyCollapseModeToLoaded: (mode: 'expanded' | 'collapsed') => void
  commentFileByItemId: DiffsCommentFileByItemId | null
  commentSections: readonly DiffsSavedCommentItem[]
  diffStats: DiffsStats | null
  errorMessage: string | null
  errorRemedy: GitHubAccessRemedy | null
  initialItems: CodeViewItem<CommentMetadata>[]
  loadState: ViewerLoadState
  onLineLinkChange: (selection: CodeViewLineSelection | null) => void
  onViewerReady: () => void
  retryLoad: () => void
  savedComments: SavedCommentsStore
  treeSource: DiffsFileTreeSource | null
  viewerKey: number
}

export function usePatchLoader({
  domain,
  onLoadStart,
  path,
  viewerRef,
  viewSettingsStore,
}: UsePatchLoaderOptions): UsePatchLoaderResult {
  const store = useStore(patchLoadLogic)
  const loadState = useSelector(store, (snapshot) => snapshot.context.status)
  const loadAttempt = useSelector(store, (snapshot) => snapshot.context.loadAttempt)
  const viewerKey = useSelector(store, (snapshot) => snapshot.context.requestId)
  const loadError = useSelector(store, (snapshot) =>
    snapshot.context.status === 'error' ? snapshot.context.error : null,
  )
  const [initialItems, setInitialItems] = useState<CodeViewItem<CommentMetadata>[]>([])
  const [allItems, setAllItems] = useState<readonly CodeViewItem<CommentMetadata>[]>([])
  // Tree data is intentionally stored separately from items so annotation
  // updates do not cascade into the file tree and trigger needless rebuilds.
  // It is updated by fetch/stream batches in this viewer route.
  const [treeSource, setTreeSource] = useState<DiffsFileTreeSource | null>(null)
  const [diffStats, setDiffStats] = useState<DiffsStats | null>(null)
  const [commentFileByItemId, setCommentFileByItemId] = useState<DiffsCommentFileByItemId | null>(
    null,
  )
  const savedComments = useStore(savedCommentsLogic)
  const commentSections = useSelector(savedComments, ({context}) => context.sections)
  // A new request id clears the data of the previous request during render, not in the load effect:
  // https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes
  const [dataRequestId, setDataRequestId] = useState(viewerKey)
  if (dataRequestId !== viewerKey) {
    setDataRequestId(viewerKey)
    setInitialItems([])
    setAllItems([])
    setTreeSource(null)
    setDiffStats(null)
    setCommentFileByItemId(null)
  }
  const appliedLineHashKeyRef = useRef<string | null>(null)
  // Tracks the ids of every item that has been handed to the viewer so we can
  // walk the full set when the user toggles collapse mode. The viewer handle
  // does not expose an enumeration API, so we maintain our own index.
  const loadedItemIdsRef = useRef<Set<string>>(new Set())

  // Pre-mutates fresh items so they arrive in the viewer matching the current
  // collapse mode, then records their ids for later bulk updates. Diff items
  // are normalized in both directions because the accumulator initializes
  // deleted-file diffs as collapsed by default — without an unconditional
  // overwrite, those would stay collapsed even when the user is in expanded
  // mode.
  const prepareItemsForViewer = useStableCallback(
    (items: readonly CodeViewItem<CommentMetadata>[]) => {
      const targetCollapsed = viewSettingsStore.getSnapshot().context.collapseMode === 'collapsed'
      for (const item of items) {
        loadedItemIdsRef.current.add(item.id)
        if (item.type === 'diff') {
          item.collapsed = targetCollapsed
        }
      }
    },
  )

  const applyCollapseModeToLoaded = useStableCallback((mode: 'expanded' | 'collapsed') => {
    const targetCollapsed = mode === 'collapsed'
    const viewer = viewerRef.current
    if (isNullish(viewer)) {
      // The viewer hasn't mounted yet (e.g. the worker pool is still warming
      // up while the header is already interactive). Rewrite any items
      // already buffered in initialItems so they arrive in the right state
      // once the viewer mounts. New items still streaming in pick up the
      // live collapse mode through prepareItemsForViewer.
      setInitialItems((prev) => {
        let changed = false
        const next = prev.map((item) => {
          if (item.type !== 'diff' || (item.collapsed === true) === targetCollapsed) {
            return item
          }
          changed = true
          return {...item, collapsed: targetCollapsed}
        })
        return changed ? next : prev
      })
      return
    }

    for (const itemId of loadedItemIdsRef.current) {
      const item = viewer.getItem(itemId)
      if (isNullish(item) || item.type !== 'diff') {
        continue
      }
      const current = item.collapsed === true
      if (current === targetCollapsed) {
        continue
      }
      item.collapsed = targetCollapsed
      item.version = getNextItemVersion(item)
      viewer.updateItem(item)
    }
  })

  const tryApplyLineHashTarget = useStableCallback(() => {
    const {hash} = window.location
    const target = parseDiffsLineHash(hash)
    if (isNullish(target)) {
      return
    }

    const applyKey = getLineHashApplyKey(store.getSnapshot().context.requestId, hash)
    if (appliedLineHashKeyRef.current === applyKey) {
      return
    }

    const viewer = viewerRef.current
    if (isNullish(viewer)) {
      return
    }

    if (applyDiffsLineHashTarget(viewer, target)) {
      appliedLineHashKeyRef.current = applyKey
    }
  })

  const handleLineLinkChange = useStableCallback((selection: CodeViewLineSelection | null) => {
    const nextHash = isNullish(selection) ? null : formatDiffsLineHash(selection)
    appliedLineHashKeyRef.current = isNullish(nextHash)
      ? null
      : getLineHashApplyKey(store.getSnapshot().context.requestId, nextHash)
    replaceLocationHash(nextHash)
  })

  useEffect(() => {
    const patchRequestKey = isNullish(domain) || domain === '' ? path : `${domain}${path}`
    const patchSearchParams = new URLSearchParams({path})
    if (!isNullish(domain) && domain !== '') {
      patchSearchParams.set('domain', domain)
    }

    const controller = new AbortController()
    store.trigger.loadStarted()
    // A render must not send events to a store, so the saved comments clear here.
    savedComments.trigger.cleared()
    const {requestId} = store.getSnapshot().context

    appliedLineHashKeyRef.current = null
    loadedItemIdsRef.current = new Set()
    onLoadStart()

    async function loadPatch() {
      try {
        const cacheKeyPrefix = encodeURIComponent(patchRequestKey)
        const preloadGrammar = createGrammarPreloader()
        const commitFullPatch = async (patchContent: string) => {
          if (!store.can.parsingStarted({requestId})) {
            return
          }
          store.trigger.parsingStarted({requestId})
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0))

          if (!store.can.loadFinished({requestId})) {
            return
          }
          const loadedData = buildDiffsData(patchContent, patchRequestKey)
          for (const item of loadedData.items.filter(isDiffItem)) {
            preloadGrammar(item.fileDiff)
          }

          setTreeSource(loadedData.treeSource)
          setCommentFileByItemId(loadedData.itemIdToFile)
          savedComments.trigger.cleared()
          setDiffStats(loadedData.diffStats)
          prepareItemsForViewer(loadedData.items)
          setInitialItems(loadedData.items)
          setAllItems(loadedData.items)
          store.trigger.loadFinished({requestId})
          await yieldToBrowser()
          tryApplyLineHashTarget()
        }

        // GitHub auth is the HttpOnly session cookie, which rides along on
        // this same-origin request; the client never handles a token.
        const response = await fetch(`/api/diffs/diff?${patchSearchParams}`, {
          cache: 'no-store',
          signal: controller.signal,
        })

        // This only catches route setup errors. GitHub fetch failures are
        // delivered while consuming the stream so the UI can enter the
        // streaming state as soon as the local transport opens.
        if (!response.ok) {
          throw await createPatchRequestError(response)
        }

        if (isNullish(response.body)) {
          const patchContent = await response.text()
          await commitFullPatch(patchContent)
          return
        }

        store.trigger.streamOpened({requestId})
        await yieldToBrowser()
        if (!store.can.itemsPublished({requestId})) {
          return
        }

        const accumulator = createDiffsDataAccumulator()
        let streamPatchIndex = 0
        let streamTreePathPrefix: string | undefined
        let pendingPublishFileCount = 0
        let pendingTreePublishFileCount = 0
        let lastPublishTime = performance.now()
        let lastWorkYieldTime = lastPublishTime
        let lastTreePublishTime = lastPublishTime
        const initialPublishFileBatchSize = getInitialBatchSize()
        const publishPhase = () => getPublishPhase(store.getSnapshot().context)

        const publishTreeSource = () => {
          if (pendingTreePublishFileCount === 0 || !store.can.treePublished({requestId})) {
            return
          }

          pendingTreePublishFileCount = 0
          store.trigger.treePublished({requestId})
          lastTreePublishTime = performance.now()
          setCommentFileByItemId(accumulator.itemIdToFile)
          setDiffStats({...accumulator.diffStats})
          setTreeSource(snapshotDiffsTreeSource(accumulator))
        }

        const publishPendingData = async () => {
          if (pendingPublishFileCount === 0 || !store.can.itemsPublished({requestId})) {
            return
          }

          pendingPublishFileCount = 0
          lastPublishTime = performance.now()
          const pendingItems = takePendingDiffsItems(accumulator)
          prepareItemsForViewer(pendingItems)
          if (publishPhase() === 'initial-items') {
            const viewer = viewerRef.current
            if (isNullish(viewer)) {
              setInitialItems((prev) => [...prev, ...pendingItems])
            } else {
              viewer.addItems(pendingItems)
            }
          } else {
            publishTreeSource()
            setInitialItems(pendingItems)
          }
          store.trigger.itemsPublished({requestId})
          await yieldToBrowser()
          tryApplyLineHashTarget()
          lastWorkYieldTime = performance.now()
        }

        const publishPendingDataIfNeeded = async () => {
          if (pendingPublishFileCount === 0) {
            return
          }

          const elapsed = performance.now() - lastPublishTime
          const hasPublishedInitialItems = publishPhase() === 'initial-items'
          const publishFileBatchSize = hasPublishedInitialItems
            ? CODE_VIEW_BATCH_COUNT
            : initialPublishFileBatchSize
          const publishInterval = hasPublishedInitialItems
            ? STREAM_PUBLISH_INTERVAL_MS
            : STREAM_INITIAL_PUBLISH_INTERVAL_MS
          if (pendingPublishFileCount < publishFileBatchSize && elapsed < publishInterval) {
            return
          }

          await publishPendingData()
        }
        const shouldDeferInitialPublishForBatchTarget = () => {
          if (publishPhase() === 'initial-items') {
            return false
          }

          const elapsed = performance.now() - lastPublishTime
          return (
            pendingPublishFileCount < initialPublishFileBatchSize &&
            elapsed < STREAM_INITIAL_PUBLISH_INTERVAL_MS
          )
        }
        const publishTreeSourceIfNeeded = () => {
          if (pendingTreePublishFileCount === 0) {
            return
          }

          const elapsed = performance.now() - lastTreePublishTime
          if (
            publishPhase() !== 'none' &&
            pendingTreePublishFileCount < STREAM_TREE_PUBLISH_FILE_BATCH_SIZE &&
            elapsed < STREAM_TREE_PUBLISH_INTERVAL_MS
          ) {
            return
          }

          publishTreeSource()
        }
        const appendStreamedFile = async (fileText: string) => {
          const patchMetadata = getStreamedPatchMetadata(fileText)
          if (!isNullish(patchMetadata)) {
            streamTreePathPrefix = getPatchTreePathPrefix(patchMetadata, streamPatchIndex++)
          }

          const fileDiff = processFile(fileText, {
            cacheKey: `${cacheKeyPrefix}-0-${accumulator.fileIndex}`,
            isGitDiff: true,
          })
          if (isNullish(fileDiff)) {
            return
          }
          preloadGrammar(fileDiff)

          const itemIdRename = appendFileDiffToDiffsData(
            accumulator,
            fileDiff,
            streamTreePathPrefix,
          )
          if (!isNullish(itemIdRename)) {
            applyDiffsItemIdRename(viewerRef.current, itemIdRename)
            if (loadedItemIdsRef.current.delete(itemIdRename.oldId)) {
              loadedItemIdsRef.current.add(itemIdRename.newId)
            }
          }
          pendingPublishFileCount++
          pendingTreePublishFileCount++
          const elapsedWork = performance.now() - lastWorkYieldTime
          if (elapsedWork >= STREAM_WORK_BUDGET_MS) {
            if (shouldDeferInitialPublishForBatchTarget()) {
              await yieldToBrowser()
              lastWorkYieldTime = performance.now()
            } else {
              await publishPendingData()
            }
          } else {
            await publishPendingDataIfNeeded()
          }
          publishTreeSourceIfNeeded()
        }

        let fallbackPatchContent: string | undefined
        for await (const item of streamGitPatchFiles(response.body)) {
          if (item.kind === 'file') {
            await appendStreamedFile(item.fileText)
          } else {
            fallbackPatchContent = item.patchContent
          }
        }
        await publishPendingData()
        publishTreeSource()
        if (!isNullish(fallbackPatchContent)) {
          await commitFullPatch(fallbackPatchContent)
          return
        }

        if (!store.can.loadFinished({requestId})) {
          return
        }
        setCommentFileByItemId(new Map(accumulator.itemIdToFile))
        setDiffStats({...accumulator.diffStats})
        setAllItems([...accumulator.items])
        store.trigger.loadFinished({requestId})
      } catch (error) {
        store.trigger.loadFailed({
          requestId,
          error: {message: getPatchLoadErrorMessage(error), remedy: getPatchLoadErrorRemedy(error)},
        })
      }
    }

    void loadPatch()

    return () => {
      controller.abort()
    }
  }, [
    domain,
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a retry bumps loadAttempt to run the load again; the patch-load-store tests cover the retry
    loadAttempt,
    onLoadStart,
    path,
    prepareItemsForViewer,
    savedComments,
    store,
    tryApplyLineHashTarget,
    viewerRef,
  ])

  useEffect(() => {
    window.addEventListener('hashchange', tryApplyLineHashTarget)
    tryApplyLineHashTarget()
    return () => {
      window.removeEventListener('hashchange', tryApplyLineHashTarget)
    }
  }, [tryApplyLineHashTarget])

  const retryLoad = useCallback(() => {
    store.trigger.retryRequested()
  }, [store])

  return {
    allItems,
    applyCollapseModeToLoaded,
    commentFileByItemId,
    commentSections,
    diffStats,
    errorMessage: loadError?.message ?? null,
    errorRemedy: loadError?.remedy ?? null,
    initialItems,
    loadState,
    onLineLinkChange: handleLineLinkChange,
    onViewerReady: tryApplyLineHashTarget,
    retryLoad,
    savedComments,
    treeSource,
    viewerKey,
  }
}

function getLineHashApplyKey(viewerKey: number, hash: string): string {
  return `${viewerKey}:${hash}`
}

function applyDiffsLineHashTarget(viewer: DiffsViewerHandle, target: DiffsLineHashTarget): boolean {
  const item = viewer.getItem(target.itemId)
  if (isNullish(item)) {
    return false
  }

  const selectedLines = viewer.getSelectedLines()
  if (
    selectedLines?.id === target.itemId &&
    areSelectionsEqual(selectedLines.range, target.range)
  ) {
    return true
  }

  if (item.collapsed === true) {
    item.collapsed = false
    item.version = getNextItemVersion(item)
    if (!viewer.updateItem(item)) {
      return false
    }
    viewer.getInstance()?.render(true)
  }

  viewer.setSelectedLines({id: target.itemId, range: target.range})
  viewer.scrollTo({
    type: 'range',
    id: target.itemId,
    range: target.range,
    align: 'center',
    behavior: 'instant',
  })
  return true
}

function applyDiffsItemIdRename(viewer: DiffsViewerHandle | null, rename: DiffsItemIdRename): void {
  viewer?.updateItemId(rename.oldId, rename.newId)
}

function getNextItemVersion(item: {version?: string | number}): number {
  return typeof item.version === 'number' ? item.version + 1 : 1
}

// The diff endpoint answers failures in JSON, carrying both the message and the
// step that unblocks the reader. The remedy rides on the error's `cause` so the
// existing throw/catch path keeps working unchanged.
async function createPatchRequestError(response: Response): Promise<Error> {
  const body = (await response.text()).trim()
  const payload = parseJSONObject(body)
  const message = typeof payload?.message === 'string' ? payload.message.trim() : ''
  if (message !== '') {
    return new Error(message, {cause: parseGitHubAccessRemedy(payload?.remedy)})
  }
  return new Error(body === '' ? `Request failed (${response.status}).` : body)
}

const jsonObjectSchema = z.record(z.string(), z.json())

function parseJSONObject(body: string): Record<string, unknown> | undefined {
  try {
    return jsonObjectSchema.safeParse(JSON.parse(body)).data
  } catch {
    return undefined
  }
}

function getPatchLoadErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') {
    return error.message
  }
  return GENERIC_PATCH_LOAD_ERROR_MESSAGE
}

function getPatchLoadErrorRemedy(error: unknown): GitHubAccessRemedy | null {
  return (error instanceof Error ? parseGitHubAccessRemedy(error.cause) : undefined) ?? null
}

function replaceLocationHash(hash: string | null): void {
  const {pathname, search} = window.location
  const nextHash = hash ?? ''
  if (window.location.hash === nextHash) {
    return
  }

  window.history.replaceState(window.history.state, '', `${pathname}${search}${nextHash}`)
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => {
    let didResolve = false
    const resolveOnce = () => {
      if (didResolve) {
        return
      }

      didResolve = true
      window.clearTimeout(timeout)
      resolve()
    }
    const timeout = window.setTimeout(resolveOnce, 50)
    window.requestAnimationFrame(resolveOnce)
  })
}
