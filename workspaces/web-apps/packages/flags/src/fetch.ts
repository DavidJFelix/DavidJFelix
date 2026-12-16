import {
  encodeFlagOverrides,
  FLAG_OVERRIDES_HEADER,
  type FlagDefinitions,
  type FlagOverrideStore,
  readFlagOverrides,
} from './flags'

/** The shape of `fetch`, without the extra properties that some runtimes add to it. */
export type FlagFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

interface CreateFlagFetchParams<Name extends string> {
  definitions: FlagDefinitions<Name>
  stores: readonly FlagOverrideStore[]
  fetch?: FlagFetch
  header?: string
}

/**
 * Makes a `fetch` that reads the overrides from the stores before each request and sends them in a
 * header, by default `x-flag-overrides`. When two stores set the same flag, the first store wins. A
 * request goes out unchanged when there are no overrides. Cookies go with a request as `fetch`
 * decides, so a server can read the header and the cookie.
 */
export function createFlagFetch<Name extends string>({
  definitions,
  stores,
  fetch: send = (input, init) => globalThis.fetch(input, init),
  header = FLAG_OVERRIDES_HEADER,
}: CreateFlagFetchParams<Name>): FlagFetch {
  return async (input, init) => {
    const overrides = await readFlagOverrides({definitions, stores})
    if (overrides.size === 0) {
      return send(input, init)
    }
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    )
    headers.set(header, encodeFlagOverrides(overrides))
    return send(input, {...init, headers})
  }
}
