import {streamChunks} from '@/lib/stream-chunks'

import {COMMIT_HASH_METADATA_PATTERN} from './git-patch-metadata'
import {isNullish} from './nullish'

const GIT_FILE_BOUNDARY = 'diff --git '
const GIT_FILE_BOUNDARY_WITH_NEWLINE = `\n${GIT_FILE_BOUNDARY}`
const GIT_FILE_BOUNDARY_SCAN_OVERLAP = GIT_FILE_BOUNDARY_WITH_NEWLINE.length - 1
const NON_WHITESPACE_PATTERN = /\S/

export type GitPatchStreamItem =
  | {kind: 'file'; fileText: string}
  | {kind: 'fallback'; patchContent: string}

// Yields each file of the patch once the next file start (or the end) shows it is complete,
// then the whole patch text when the stream holds no file boundary at all.
export async function* streamGitPatchFiles(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<GitPatchStreamItem> {
  const decoder = new TextDecoder()
  const parser = createGitPatchFileStreamParser()

  for await (const chunk of streamChunks(body)) {
    if (chunk.byteLength > 0) {
      parser.push(decoder.decode(chunk, {stream: true}))
      yield* availableFiles(parser)
    }
  }

  const finalText = decoder.decode()
  if (finalText.length > 0) {
    parser.push(finalText)
    yield* availableFiles(parser)
  }
  const result = parser.finish()
  if (!isNullish(result.fileText)) {
    yield {kind: 'file', fileText: result.fileText}
  }
  yield* availableFiles(parser)
  if (!isNullish(result.fallbackPatchContent)) {
    yield {kind: 'fallback', patchContent: result.fallbackPatchContent}
  }
}

export function getStreamedPatchMetadata(fileText: string): string | undefined {
  const diffBoundaryIndex = findNextGitFileBoundary(fileText, 0)
  if (isNullish(diffBoundaryIndex) || diffBoundaryIndex <= 0) {
    return undefined
  }

  const metadata = fileText.slice(0, diffBoundaryIndex)
  return COMMIT_HASH_METADATA_PATTERN.test(metadata) ? metadata : undefined
}

interface GitPatchFileStreamFinishResult {
  fallbackPatchContent?: string
  fileText?: string
}

interface GitPatchFileStreamParser {
  finish(): GitPatchFileStreamFinishResult
  push(chunk: string): void
  takeAvailableFile(): string | undefined
}

function* availableFiles(parser: GitPatchFileStreamParser): Generator<GitPatchStreamItem> {
  for (
    let fileText = parser.takeAvailableFile();
    !isNullish(fileText);
    fileText = parser.takeAvailableFile()
  ) {
    yield {kind: 'file', fileText}
  }
}

// Buffers the current file until the following `diff --git` header arrives so
// each parsed file is complete before it is appended to the viewer.
function createGitPatchFileStreamParser(): GitPatchFileStreamParser {
  let buffer = ''
  // A search on a string built with += copies all of it, so chunks with no file start wait here.
  let heldChunks: string[] = []
  let streamTail = ''
  let currentFileBoundaryIndex: number | undefined
  let nextBoundarySearchIndex = 0
  let sawFileBoundary = false

  function takeAvailableFile(): string | undefined {
    if (isNullish(currentFileBoundaryIndex)) {
      currentFileBoundaryIndex = findNextGitFileBoundary(buffer, nextBoundarySearchIndex)
      if (isNullish(currentFileBoundaryIndex)) {
        nextBoundarySearchIndex = getNextBoundarySearchIndex(buffer, 0)
        return undefined
      }

      sawFileBoundary = true
      nextBoundarySearchIndex = currentFileBoundaryIndex + 1
    }

    for (;;) {
      const fileBoundaryIndex = currentFileBoundaryIndex
      if (isNullish(fileBoundaryIndex)) {
        return undefined
      }

      const nextBoundaryIndex = findNextGitFileBoundary(buffer, nextBoundarySearchIndex)
      if (isNullish(nextBoundaryIndex)) {
        nextBoundarySearchIndex = getNextBoundarySearchIndex(buffer, fileBoundaryIndex + 1)
        return undefined
      }

      const splitIndex = getStreamedFileSplitIndex(buffer, fileBoundaryIndex, nextBoundaryIndex)
      const fileText = buffer.slice(0, splitIndex)

      buffer = buffer.slice(splitIndex)
      currentFileBoundaryIndex = findNextGitFileBoundary(buffer, 0)
      nextBoundarySearchIndex = isNullish(currentFileBoundaryIndex)
        ? 0
        : currentFileBoundaryIndex + 1
      if (NON_WHITESPACE_PATTERN.test(fileText)) {
        return fileText
      }
    }
  }

  return {
    push(chunk: string) {
      if (chunk.length === 0) {
        return
      }
      const scanText = streamTail + chunk
      streamTail = scanText.slice(-GIT_FILE_BOUNDARY_SCAN_OVERLAP)
      if (
        buffer.length >= GIT_FILE_BOUNDARY_WITH_NEWLINE.length &&
        !scanText.includes(GIT_FILE_BOUNDARY_WITH_NEWLINE)
      ) {
        heldChunks.push(chunk)
        return
      }
      buffer += heldChunks.join('') + chunk
      heldChunks = []
    },
    takeAvailableFile,
    finish() {
      buffer += heldChunks.join('')
      heldChunks = []
      const fileText = takeAvailableFile()
      if (!isNullish(fileText)) {
        return {fileText}
      }

      if (!NON_WHITESPACE_PATTERN.test(buffer)) {
        buffer = ''
        return {}
      }
      if (!sawFileBoundary) {
        const fullPatchText = buffer
        buffer = ''
        return {fallbackPatchContent: fullPatchText}
      }

      const finalFileText = buffer
      buffer = ''
      return {fileText: finalFileText}
    },
  }
}

function getNextBoundarySearchIndex(text: string, minimumIndex: number): number {
  return Math.max(minimumIndex, text.length - GIT_FILE_BOUNDARY_SCAN_OVERLAP)
}

function findNextGitFileBoundary(text: string, fromIndex: number): number | undefined {
  const startIndex = Math.max(fromIndex, 0)
  if (startIndex === 0 && text.startsWith(GIT_FILE_BOUNDARY)) {
    return 0
  }

  const boundaryIndex = text.indexOf(GIT_FILE_BOUNDARY_WITH_NEWLINE, startIndex)
  return boundaryIndex === -1 ? undefined : boundaryIndex + 1
}

function getStreamedFileSplitIndex(
  text: string,
  firstBoundaryIndex: number,
  nextBoundaryIndex: number,
): number {
  return (
    findLastCommitMetadataBoundary(text, firstBoundaryIndex + 1, nextBoundaryIndex) ??
    nextBoundaryIndex
  )
}

function findLastCommitMetadataBoundary(
  text: string,
  startIndex: number,
  endIndex: number,
): number | undefined {
  const minimumBoundaryIndex = Math.max(startIndex, 0)
  const maximumBoundaryIndex = Math.min(endIndex, text.length)
  if (minimumBoundaryIndex >= maximumBoundaryIndex) {
    return undefined
  }

  let newlineIndex = text.lastIndexOf('\nFrom ', maximumBoundaryIndex - 1)
  for (;;) {
    if (newlineIndex === -1) {
      return undefined
    }

    const boundaryIndex = newlineIndex + 1
    if (boundaryIndex < minimumBoundaryIndex) {
      return undefined
    }
    if (boundaryIndex >= maximumBoundaryIndex) {
      newlineIndex = text.lastIndexOf('\nFrom ', newlineIndex - 1)
      continue
    }

    const lineEndIndex = text.indexOf('\n', boundaryIndex + 1)
    const line = text.slice(
      boundaryIndex,
      lineEndIndex === -1 || lineEndIndex > maximumBoundaryIndex
        ? maximumBoundaryIndex
        : lineEndIndex,
    )
    if (COMMIT_HASH_METADATA_PATTERN.test(line)) {
      return boundaryIndex
    }
    newlineIndex = text.lastIndexOf('\nFrom ', newlineIndex - 1)
  }
}
