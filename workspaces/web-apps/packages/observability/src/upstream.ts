/** The shape of `fetch`, without the extra properties that some runtimes add to it. */
export type RelayFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

export const defaultFetch: RelayFetch = (input, init) => globalThis.fetch(input, init)

// Limits the wait for the start of the upstream answer, not for its body.
export const UPSTREAM_TIME_LIMIT_MS = 10_000

interface FetchWithinTimeLimitParams {
  fetch: RelayFetch
  url: string
  init: RequestInit
}

export async function fetchWithinTimeLimit({
  fetch,
  url,
  init,
}: FetchWithinTimeLimitParams): Promise<Response> {
  const timeLimit = new AbortController()
  const timer = setTimeout(() => {
    timeLimit.abort()
  }, UPSTREAM_TIME_LIMIT_MS)
  const signal = init.signal ? AbortSignal.any([timeLimit.signal, init.signal]) : timeLimit.signal
  try {
    return await fetch(url, {...init, signal})
  } catch (error) {
    if (timeLimit.signal.aborted) {
      return new Response(null, {status: 504})
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}
