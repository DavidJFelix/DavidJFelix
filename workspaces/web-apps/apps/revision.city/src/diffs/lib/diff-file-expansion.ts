import {getLoaderErrorStatus} from './loader-error'
import {isFileTooLargeError} from './read-limited-text'

export const MAX_EXPANDED_FILE_BYTES = 5_000_000

const CONTENT_TOO_LARGE_STATUS = 413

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
  return {
    message: error instanceof Error ? error.message : 'Unknown error',
    status: getLoaderErrorStatus(error),
  }
}
