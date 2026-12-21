// The GitHub REST client and the page walk that the PR comment scripts share.
// Each script keeps its own rules for which comments it may change.

export interface GhResponse {
  readonly status: number
  readonly body: unknown
}

export type GhClient = (method: string, path: string, payload?: unknown) => Promise<GhResponse>

export interface GhClientParams {
  readonly token: string
  readonly userAgent: string
  // Test seam: replaces the network call.
  readonly fetch?: (url: string, init?: RequestInit) => Promise<Response>
}

export function makeGhClient({
  token,
  userAgent,
  fetch: fetchImpl = fetch,
}: GhClientParams): GhClient {
  return async (method, path, payload) => {
    const res = await fetchImpl(`https://api.github.com${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'user-agent': userAgent,
      },
      ...(payload === undefined ? {} : {body: JSON.stringify(payload)}),
    })
    if (!res.ok) {
      // Error bodies are text; keep them readable in the failure message.
      return {status: res.status, body: await res.text()}
    }
    // DELETE answers 204 No Content, which has no JSON to parse.
    return {status: res.status, body: res.status === 204 ? undefined : await res.json()}
  }
}

export const isOk = ({status}: GhResponse): boolean => status >= 200 && status < 300

export function ghError(method: string, path: string, res: GhResponse): Error {
  return new Error(`GitHub API ${method} ${path} -> HTTP ${res.status} ${String(res.body)}`)
}

const PAGE_SIZE = 100

export type Page<T> =
  | {readonly ok: true; readonly items: readonly T[]}
  | {readonly ok: false; readonly failure: GhResponse}

export interface PaginateParams<T> {
  readonly gh: GhClient
  readonly path: string
  readonly items: (body: unknown) => readonly T[]
}

// A failed first page goes back to the caller, because the compare endpoint
// uses a 404 or 422 as a signal.
export async function paginate<T>({gh, path, items}: PaginateParams<T>): Promise<Page<T>> {
  // Each page asks for the next one only once it came back full.
  const readFrom = async (page: number): Promise<Page<T>> => {
    const pagePath = `${path}?per_page=${PAGE_SIZE}&page=${page}`
    const res = await gh('GET', pagePath)
    if (res.status !== 200) {
      if (page === 1) {
        return {ok: false, failure: res}
      }
      throw ghError('GET', pagePath, res)
    }
    const batch = items(res.body)
    if (batch.length < PAGE_SIZE) {
      return {ok: true, items: batch}
    }
    const rest = await readFrom(page + 1)
    return rest.ok ? {ok: true, items: [...batch, ...rest.items]} : rest
  }
  return readFrom(1)
}

export async function listAll<T>(params: PaginateParams<T>): Promise<readonly T[]> {
  const page = await paginate(params)
  if (!page.ok) {
    throw ghError('GET', params.path, page.failure)
  }
  return page.items
}
