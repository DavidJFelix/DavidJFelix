import {isRecord, readOptionalString} from '@/lib/json-read'

const FALLBACK_TEXT = 'Could not load the file. Try again.'
const STATUS_WITH_TEXT_FOR_PEOPLE = {
  signInNeeded: 401,
  fileTooLarge: 413,
  notTextFile: 422,
  rateLimited: 429,
}
const STATUSES_WITH_TEXT_FOR_PEOPLE: ReadonlySet<number> = new Set(
  Object.values(STATUS_WITH_TEXT_FOR_PEOPLE),
)

export interface CreateDiffFileLoadErrorParams {
  body: string
  status: number
}

export function createDiffFileLoadError({body, status}: CreateDiffFileLoadErrorParams): Error {
  const jsonError = readJSONError(body)
  const detail = jsonError ?? body
  return new Error(
    detail === ''
      ? `Diffs file loader failed (${status}).`
      : `Diffs file loader failed (${status}): ${detail}`,
    {cause: {jsonError, status}},
  )
}

// Other answers can hold an upstream answer, HTML or a stack.
export function getDiffFileLoadErrorText(error: unknown): string {
  if (!(error instanceof Error) || !isRecord(error.cause)) {
    return FALLBACK_TEXT
  }
  const {jsonError, status} = error.cause
  const isForPeople = typeof status === 'number' && STATUSES_WITH_TEXT_FOR_PEOPLE.has(status)
  return isForPeople && typeof jsonError === 'string' ? jsonError : FALLBACK_TEXT
}

function readJSONError(body: string): string | undefined {
  try {
    const data: unknown = JSON.parse(body)
    return isRecord(data) ? readOptionalString(data.error) : undefined
  } catch {
    return undefined
  }
}
