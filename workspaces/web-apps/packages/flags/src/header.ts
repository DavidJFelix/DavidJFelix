import {FLAG_OVERRIDES_HEADER, type FlagOverrideSource} from './flags'

interface FromHeaderOptions {
  name?: string
}

/**
 * Reads flag overrides from a request header, by default `x-flag-overrides`. A browser cannot add a
 * header to a page load, so this source sees the requests of `createFlagFetch`, tests and other
 * clients only.
 */
export function fromHeader({
  name = FLAG_OVERRIDES_HEADER,
}: FromHeaderOptions = {}): FlagOverrideSource {
  return (request) => request.headers.get(name) ?? undefined
}
