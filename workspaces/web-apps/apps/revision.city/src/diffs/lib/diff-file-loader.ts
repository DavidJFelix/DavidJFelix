import type {
  FileContents,
  FileDiffContentsLoader,
  FileDiffLoadedFiles,
  FileDiffMetadata,
} from '@pierre/diffs'
import {isRecord} from '@/lib/json-read'

import {canReadCodebergFiles} from './codeberg-diff-source'
import {createDiffFileLoadError} from './diff-file-load-error'
import {parseGitHubDiffSource} from './github-diff-source'
import {isNullish} from './nullish'

type DiffFileLoaderFetch = (
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
) => ReturnType<typeof fetch>

export interface DiffFileLoadFailure {
  error: unknown
  fileName: string
}

interface DiffFileLoaderOptions {
  endpoint?: string
  fetch?: DiffFileLoaderFetch
  onFailure?: (failure: DiffFileLoadFailure) => void
}

interface LoadedDiffFilesResponse {
  oldFile: FileContents | null
  newFile: FileContents | null
}

// Creates a Diffs `loadDiffFiles` callback for GitHub routes supported by
// Diffs. Browser code only talks to Diffs's same-origin API route; the server
// reads GitHub auth from the session cookie that rides along on the request.
export function createGitHubDiffFileLoader(
  path: string,
  options: DiffFileLoaderOptions = {},
): FileDiffContentsLoader | undefined {
  if (isNullish(parseGitHubDiffSource(path))) {
    return undefined
  }
  return createDiffFileLoader({
    endpoint: options.endpoint ?? '/api/diffs/github-diff-file',
    fetcher: options.fetch ?? fetch,
    onFailure: options.onFailure,
    path,
  })
}

// Creates a Diffs `loadDiffFiles` callback for Codeberg pull requests and
// commits. A compare gets none, because the server cannot find the merge base
// of a compare range.
export function createCodebergDiffFileLoader(
  path: string,
  options: DiffFileLoaderOptions = {},
): FileDiffContentsLoader | undefined {
  if (!canReadCodebergFiles(path)) {
    return undefined
  }
  return createDiffFileLoader({
    endpoint: options.endpoint ?? '/api/diffs/codeberg-diff-file',
    fetcher: options.fetch ?? fetch,
    onFailure: options.onFailure,
    path,
  })
}

interface CreateDiffFileLoaderParams {
  endpoint: string
  fetcher: DiffFileLoaderFetch
  onFailure: DiffFileLoaderOptions['onFailure']
  path: string
}

function createDiffFileLoader({
  endpoint,
  fetcher,
  onFailure,
  path,
}: CreateDiffFileLoaderParams): FileDiffContentsLoader {
  const loadedFilesCache = new Map<string, Promise<FileDiffLoadedFiles>>()

  return (fileDiff) => {
    switch (fileDiff.type) {
      case 'new':
      case 'deleted':
        return Promise.reject(new Error(`Diffs file loader cannot hydrate ${fileDiff.type} diffs.`))
      case 'change':
      case 'rename-changed':
      case 'rename-pure': {
        const cacheKey = `${getFileDiffVersion(fileDiff)}\0${fileDiff.type}\0${fileDiff.prevName ?? ''}\0${fileDiff.name}`
        const cached = loadedFilesCache.get(cacheKey)
        if (!isNullish(cached)) {
          return cached
        }

        const promise = fetchLoadedDiffFiles({
          endpoint,
          sourcePath: path,
          type: fileDiff.type,
          name: fileDiff.name,
          prevName: fileDiff.prevName,
          fetcher,
        }).catch((error: unknown) => {
          loadedFilesCache.delete(cacheKey)
          onFailure?.({error, fileName: fileDiff.name})
          throw error
        })
        loadedFilesCache.set(cacheKey, promise)
        return promise
      }
    }
  }
}

function getFileDiffVersion(fileDiff: FileDiffMetadata): string {
  return [fileDiff.cacheKey ?? '', fileDiff.prevObjectId ?? '', fileDiff.newObjectId ?? ''].join(
    '\0',
  )
}

interface FetchLoadedDiffFilesParams {
  endpoint: string
  sourcePath: string
  type: string
  name: string
  prevName: string | undefined
  fetcher: DiffFileLoaderFetch
}

async function fetchLoadedDiffFiles({
  endpoint,
  sourcePath,
  type,
  name,
  prevName,
  fetcher,
}: FetchLoadedDiffFilesParams): Promise<FileDiffLoadedFiles> {
  const response = await fetcher(createEndpointURL({endpoint, sourcePath, type, name, prevName}), {
    cache: 'no-store',
  })
  if (!response.ok) {
    throw createDiffFileLoadError({body: (await response.text()).trim(), status: response.status})
  }

  return normalizeLoadedDiffFiles(await response.json(), type)
}

interface CreateEndpointURLParams {
  endpoint: string
  sourcePath: string
  type: string
  name: string
  prevName: string | undefined
}

function createEndpointURL({
  endpoint,
  sourcePath,
  type,
  name,
  prevName,
}: CreateEndpointURLParams): string {
  const searchParams = new URLSearchParams({path: sourcePath, type, name})
  if (!isNullish(prevName)) {
    searchParams.set('prevName', prevName)
  }
  return `${endpoint}?${searchParams}`
}

function normalizeLoadedDiffFiles(data: unknown, type: string): FileDiffLoadedFiles {
  if (!isRecord(data)) {
    throw new Error('Diffs file loader returned an invalid response.')
  }

  const files: LoadedDiffFilesResponse = {
    oldFile: normalizeFileContents(data.oldFile),
    newFile: normalizeFileContents(data.newFile),
  }

  if (type === 'rename-pure') {
    if (files.oldFile !== null || files.newFile === null) {
      throw new Error('Diffs file loader returned an invalid pure rename response.')
    }
    return {oldFile: null, newFile: files.newFile}
  }

  if (files.oldFile === null || files.newFile === null) {
    throw new Error('Diffs file loader returned an invalid changed-file response.')
  }
  return {oldFile: files.oldFile, newFile: files.newFile}
}

function normalizeFileContents(value: unknown): FileContents | null {
  if (isNullish(value)) {
    return null
  }
  if (!isRecord(value)) {
    throw new Error('Diffs file loader returned an invalid file.')
  }

  const {cacheKey, contents, name} = value
  if (typeof name !== 'string' || typeof contents !== 'string') {
    throw new TypeError('Diffs file loader returned an invalid file.')
  }

  return {
    name,
    contents,
    cacheKey: typeof cacheKey === 'string' ? cacheKey : undefined,
  }
}
