import {DEFAULT_MESSAGES, i18n} from '@pierre/diffs'

import {isRecord, readOptionalString} from '@/lib/json-read'

import {MAX_EXPANDED_FILE_BYTES} from './diff-file-expansion'
import {createLoaderError, getLoaderErrorStatus} from './loader-error'

const FAILED_TO_LOAD_LINES = DEFAULT_MESSAGES.failedToLoadUnchangedLines
const REASON_BY_STATUS: ReadonlyMap<number, string> = new Map([
  [401, 'sign in with GitHub'],
  [413, `file is over ${MAX_EXPANDED_FILE_BYTES / 1_000_000} MB`],
  [422, 'not a text file'],
  [429, 'rate limited, try again later'],
])

export interface CreateDiffFileLoadErrorParams {
  body: string
  status: number
}

export function createDiffFileLoadError({body, status}: CreateDiffFileLoadErrorParams): Error {
  const detail = readJSONError(body) ?? body
  return createLoaderError({
    message:
      detail === ''
        ? `Diffs file loader failed (${status}).`
        : `Diffs file loader failed (${status}): ${detail}`,
    status,
  })
}

export function setSeparatorFailureLabel(error: unknown) {
  const reason = REASON_BY_STATUS.get(getLoaderErrorStatus(error))
  i18n.set({
    messages: {
      failedToLoadUnchangedLines:
        reason === undefined ? FAILED_TO_LOAD_LINES : `${FAILED_TO_LOAD_LINES}: ${reason}`,
    },
  })
}

function readJSONError(body: string): string | undefined {
  try {
    const data: unknown = JSON.parse(body)
    return isRecord(data) ? readOptionalString(data.error) : undefined
  } catch {
    return undefined
  }
}
