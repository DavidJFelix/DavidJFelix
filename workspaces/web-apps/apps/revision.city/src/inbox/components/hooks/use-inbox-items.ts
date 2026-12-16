import {useEffect, useState} from 'react'

import {
  INBOX_REASONS,
  INBOX_REVIEW_STATUSES,
  type InboxItem,
  type InboxReview,
} from '@/inbox/lib/inbox-item'
import {isRecord, readOptionalDate, readOptionalString} from '@/lib/json-read'
import type {Severity} from '@/reviews/lib/findings'

const INBOX_ENDPOINT = '/api/inbox'

// The type requires a key for each severity. The page does not import `SEVERITIES`, so that the
// client bundle takes no review code.
const KNOWN_SEVERITIES: Record<Severity, true> = {
  critical: true,
  high: true,
  medium: true,
  low: true,
  info: true,
}

// One load does at most 8 GitHub searches, and GitHub lets one user do 30 searches a minute. Loads
// start at least this gap apart, so one minute has at most 3 loads.
export const FOCUS_RELOAD_GAP_MS = 30_000

export type InboxItemsStatus = 'idle' | 'loading' | 'error' | 'sign-in-again' | 'loaded'

export interface InboxItemsState {
  status: InboxItemsStatus
  // Each open pull request occurs one time, and the most recent update is first.
  items: InboxItem[]
  // True when GitHub has more open pull requests than the items.
  isTruncated: boolean
}

const IDLE_STATE: InboxItemsState = {status: 'idle', items: [], isTruncated: false}
const LOADING_STATE: InboxItemsState = {status: 'loading', items: [], isTruncated: false}
const ERROR_STATE: InboxItemsState = {status: 'error', items: [], isTruncated: false}
const SIGN_IN_AGAIN_STATE: InboxItemsState = {
  status: 'sign-in-again',
  items: [],
  isTruncated: false,
}

// The inbox of the signed-in visitor. It loads one time, and again when the window gets the focus
// back after the gap, because the list goes out of date while the visitor works on GitHub. During
// a reload and after a failed reload, the loaded list stays. While `enabled` is false, the hook
// sends no request, so the page can wait until it knows the GitHub session.
export function useInboxItems(enabled: boolean): InboxItemsState {
  const [state, setState] = useState<InboxItemsState>(IDLE_STATE)

  useEffect(() => {
    if (!enabled) {
      return undefined
    }

    let isCancelled = false
    let isLoading = false
    let lastStartTime = 0
    const load = () => {
      if (isLoading) {
        return
      }
      isLoading = true
      lastStartTime = Date.now()
      setState((previous) => (previous.status === 'loaded' ? previous : LOADING_STATE))
      void fetchInboxItems().then((loaded) => {
        isLoading = false
        if (isCancelled) {
          return
        }
        setState((previous) =>
          loaded.status === 'error' && previous.status === 'loaded' ? previous : loaded,
        )
      })
    }

    const reloadOnFocus = () => {
      if (Date.now() - lastStartTime >= FOCUS_RELOAD_GAP_MS) {
        load()
      }
    }

    load()
    window.addEventListener('focus', reloadOnFocus)
    return () => {
      isCancelled = true
      window.removeEventListener('focus', reloadOnFocus)
    }
  }, [enabled])

  return state
}

async function fetchInboxItems(): Promise<InboxItemsState> {
  try {
    const response = await fetch(INBOX_ENDPOINT, {cache: 'no-store'})
    if (response.status === 401) {
      return SIGN_IN_AGAIN_STATE
    }
    if (!response.ok) {
      return ERROR_STATE
    }

    const data: unknown = await response.json()
    if (!isRecord(data) || !Array.isArray(data.items)) {
      return ERROR_STATE
    }
    return {
      status: 'loaded',
      items: data.items.flatMap((value) => readInboxItem(value) ?? []),
      isTruncated: data.isTruncated === true,
    }
  } catch {
    return ERROR_STATE
  }
}

// The reader ignores a reason that it does not know, because the server can be newer than the
// page. It drops an item that has no known reason. A list of requested reviewers that is missing
// or of the wrong shape reads as empty, because the page can be newer than the server.
function readInboxItem(value: unknown): InboxItem | undefined {
  if (
    !isRecord(value) ||
    typeof value.owner !== 'string' ||
    typeof value.repo !== 'string' ||
    typeof value.number !== 'number' ||
    typeof value.title !== 'string' ||
    typeof value.draft !== 'boolean' ||
    !isStringArray(value.assigneeLogins) ||
    !isStringArray(value.reasons)
  ) {
    return undefined
  }
  const itemReasons = value.reasons
  const reasons = INBOX_REASONS.filter((reason) => itemReasons.includes(reason))
  if (reasons.length === 0) {
    return undefined
  }
  return {
    owner: value.owner,
    repo: value.repo,
    number: value.number,
    title: value.title,
    authorLogin: readOptionalString(value.authorLogin),
    updatedAt: readOptionalDate(value.updatedAt),
    draft: value.draft,
    assigneeLogins: value.assigneeLogins,
    requestedReviewerLogins: readStringArray(value.requestedReviewerLogins),
    requestedTeamCombinedSlugs: readStringArray(value.requestedTeamCombinedSlugs),
    reasons,
    latestReview: readInboxReview(value.latestReview),
  }
}

// The reader drops a review of the wrong shape and keeps its item. It ignores a severity that it
// does not know, because the server can be newer than the page.
function readInboxReview(value: unknown): InboxReview | undefined {
  if (!isRecord(value)) {
    return undefined
  }
  const status = INBOX_REVIEW_STATUSES.find((known) => known === value.status)
  const startedAt = readOptionalDate(value.startedAt)
  const {reportedFindingCount} = value
  if (
    status === undefined ||
    startedAt === undefined ||
    typeof reportedFindingCount !== 'number' ||
    !Number.isInteger(reportedFindingCount) ||
    reportedFindingCount < 0
  ) {
    return undefined
  }
  return {
    status,
    reportedFindingCount,
    highestReportedSeverity: isSeverity(value.highestReportedSeverity)
      ? value.highestReportedSeverity
      : undefined,
    startedAt,
    finishedAt: readOptionalDate(value.finishedAt),
  }
}

function isSeverity(value: unknown): value is Severity {
  return typeof value === 'string' && Object.hasOwn(KNOWN_SEVERITIES, value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

function readStringArray(value: unknown): string[] {
  return isStringArray(value) ? value : []
}
