/** The shape of `fetch`, without the extra properties that some runtimes add to it. */
export type RelayFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

export const defaultFetch: RelayFetch = (input, init) => globalThis.fetch(input, init)

// A stalled upstream must not hold the worker until the platform deadline.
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
  try {
    return await fetch(url, {...init, signal: timeLimit.signal})
  } catch (error) {
    if (timeLimit.signal.aborted) {
      return new Response(null, {status: 504})
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}
