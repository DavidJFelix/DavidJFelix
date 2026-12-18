import type {FileContents} from '@pierre/diffs'

import {getLoaderErrorStatus} from './loader-error'
import {isFileTooLargeError} from './read-limited-text'

export const MAX_EXPANDED_FILE_BYTES = 5_000_000
// JSON writes each byte of text in at most two bytes, so only a non-text file goes over this.
export const MAX_EXPANDED_FILE_JSON_BYTES = 2 * MAX_EXPANDED_FILE_BYTES

const CONTENT_TOO_LARGE_STATUS = 413
// Not 415: that status is about the media type of request content, and this GET has none.
const UNPROCESSABLE_CONTENT_STATUS = 422
const NOT_TEXT_FILE = 'not-text-file'
const SHORT_ESCAPE_CODES = new Set(
  ['"', '\\', '\b', '\t', '\n', '\f', '\r'].map((char) => char.charCodeAt(0)),
)

export interface ExpandedFiles {
  oldFile: FileContents | null
  newFile: FileContents | null
}

export interface ExpansionFailure {
  message: string
  status: number
}

export interface GetExpansionFailureParams {
  error: unknown
  fileName: string
}

export function getExpansionFailure({
  error,
  fileName,
}: GetExpansionFailureParams): ExpansionFailure {
  if (isFileTooLargeError(error)) {
    return {
      message: `${fileName} is larger than ${MAX_EXPANDED_FILE_BYTES / 1_000_000} MB, so the viewer cannot expand it.`,
      status: CONTENT_TOO_LARGE_STATUS,
    }
  }
  if (error instanceof Error && error.cause === NOT_TEXT_FILE) {
    return {
      message: `${fileName} is not a text file, so the viewer cannot expand it.`,
      status: UNPROCESSABLE_CONTENT_STATUS,
    }
  }
  return {
    message: error instanceof Error ? error.message : 'Unknown error',
    status: getLoaderErrorStatus(error),
  }
}

// `Response.json` can write a side in six times its size, so this check runs before it.
export function assertWithinJSONBound(files: ExpandedFiles): void {
  const isOverBound = [files.oldFile, files.newFile].some(
    (file) =>
      file !== null &&
      countJSONStringBytes(file.contents, MAX_EXPANDED_FILE_JSON_BYTES) >
        MAX_EXPANDED_FILE_JSON_BYTES,
  )
  if (isOverBound) {
    throw new Error(`A side is over ${MAX_EXPANDED_FILE_JSON_BYTES} bytes as JSON.`, {
      cause: NOT_TEXT_FILE,
    })
  }
}

// Leaves out the two quotes that `JSON.stringify` adds.
export function countJSONStringBytes(text: string, stopAfterBytes: number): number {
  let byteCount = 0
  for (let index = 0; index < text.length && byteCount <= stopAfterBytes; index += 1) {
    byteCount += countJSONCodeUnitBytes(text, index)
  }
  return byteCount
}

function countJSONCodeUnitBytes(text: string, index: number): number {
  const code = text.charCodeAt(index)
  if (SHORT_ESCAPE_CODES.has(code)) {
    return 2
  }
  // JSON writes the other control characters as `\u00XX`.
  if (code < 0x20) {
    return 6
  }
  if (code < 0x80) {
    return 1
  }
  if (code < 0x800) {
    return 2
  }
  // Each half of a surrogate pair counts two of its four UTF-8 bytes.
  // JSON writes a lone half as a six-character escape such as `\ud800`.
  if (isHighSurrogate(code)) {
    return isLowSurrogate(text.charCodeAt(index + 1)) ? 2 : 6
  }
  if (isLowSurrogate(code)) {
    return isHighSurrogate(text.charCodeAt(index - 1)) ? 2 : 6
  }
  return 3
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff
}
