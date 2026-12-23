import {createGitHubApiUrl, createGitHubHeaders, type GitHubFetch} from '@/lib/github-http'
import {isRecord, readOptionalNumber, readOptionalString} from '@/lib/json-read'

import {
  defaultResponseCache,
  GITHUB_CACHE_KEY_ROOT,
  noteAppBudgetAnswer,
  type ResponseCache,
  readAppBudgetHold,
} from './github-app-budget'
import type {AppPublicTokenSource} from './github-app-public-token'
import {encodeURLSegment, type GitHubRepo} from './github-diff-source'
import {isNullish} from './nullish'

// A human page load waits on this lookup for its title, so past this the page
// falls back to what the URL already says rather than holding the reader. One
// deadline covers the whole lookup: every attempt, and reading the body.
const DEFAULT_TIMEOUT_MS = 2_000
// A hit stays fresh for an hour: titles rarely change, and the point of the
// cache is one GitHub call per pull request per edge, not one per scraper. A
// miss is kept briefly, so a repository made public shows up without a wait.
const HIT_MAX_AGE_SECONDS = 60 * 60
const MISS_MAX_AGE_SECONDS = 5 * 60
const PULLS_CACHE_KEY_ROOT = `${GITHUB_CACHE_KEY_ROOT}pulls/`

export type PullRequestState = 'open' | 'closed' | 'merged'

export interface PublicPullRequest {
  title: string
  author?: string
  state: PullRequestState
  draft: boolean
  additions?: number
  deletions?: number
  changedFiles?: number
}

export interface FetchPublicPullRequestParams {
  repo: GitHubRepo
  number: string
  fetch?: GitHubFetch
  // The app's installation token for public reads, so the lookup uses the
  // app's rate limit and not the anonymous limit of the Worker's address.
  appToken?: AppPublicTokenSource
  cache?: ResponseCache
  timeoutMs?: number
}

type PullRequestLookup =
  | {kind: 'found'; pull: PublicPullRequest}
  | {kind: 'missing'}
  | {kind: 'unavailable'}

// Reads what GitHub tells anyone about a pull request, for the share card and
// the page title. Never authenticates as the visitor: a card is served to
// whoever holds the link, so it may carry only what the link already reveals
// to the public. An answer from a private repository reads as missing, even
// when the app's token can see it. A private or
// missing pull request reads as undefined, and so does GitHub being unreachable.
export async function fetchPublicPullRequest({
  repo,
  number,
  fetch: fetcher = fetch,
  appToken,
  cache = defaultResponseCache(),
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: FetchPublicPullRequestParams): Promise<PublicPullRequest | undefined> {
  const cacheKey = new Request(
    `${PULLS_CACHE_KEY_ROOT}${encodeURLSegment(repo.owner)}/${encodeURLSegment(repo.repo)}/${encodeURLSegment(number)}`,
  )
  const cached = await readCachedLookup(cache, cacheKey)
  if (!isNullish(cached)) {
    return cached.kind === 'found' ? cached.pull : undefined
  }

  const lookup = await lookupPullRequest({repo, number, fetcher, appToken, cache, timeoutMs})
  if (lookup.kind === 'unavailable') {
    return undefined
  }
  await writeCachedLookup(cache, cacheKey, lookup)
  return lookup.kind === 'found' ? lookup.pull : undefined
}

interface LookupPullRequestParams {
  repo: GitHubRepo
  number: string
  fetcher: GitHubFetch
  appToken: AppPublicTokenSource | undefined
  cache: ResponseCache | undefined
  timeoutMs: number
}

async function lookupPullRequest({
  repo,
  number,
  fetcher,
  appToken,
  cache,
  timeoutMs,
}: LookupPullRequestParams): Promise<PullRequestLookup> {
  const url = createGitHubApiUrl({
    path: `/repos/${encodeURLSegment(repo.owner)}/${encodeURLSegment(repo.repo)}/pulls/${encodeURLSegment(number)}`,
  })
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
  }, timeoutMs)
  try {
    // A spent limit is GitHub's answer for everyone until the reset; a rejected
    // token only takes the app's name off the request.
    const hold = await readAppBudgetHold({cache})
    if (hold === 'rate-limited') {
      return {kind: 'unavailable'}
    }
    const token =
      isNullish(appToken) || hold === 'credentials-rejected'
        ? undefined
        : await untilAborted({promise: appToken(), signal: controller.signal})
    let offered = !isNullish(token)
    let answer = await fetchJSON({url, fetcher, token, signal: controller.signal})
    let noted = await noteAnswer({cache, answer, offered})
    // GitHub rejecting the app's token would otherwise take every card down
    // with it: one anonymous retry keeps public cards working at the lower
    // limit, and the rejection is remembered so later lookups skip the attempt
    // for an hour.
    if (noted === 'credentials-rejected') {
      offered = false
      answer = await fetchJSON({url, fetcher, token: undefined, signal: controller.signal})
      noted = await noteAnswer({cache, answer, offered})
    }
    if (isNullish(answer)) {
      return {kind: 'unavailable'}
    }
    if (answer.response.status === 404) {
      return {kind: 'missing'}
    }
    // The app's token reaches a private repository in the installation, but
    // its metadata-only permission gets 403 on the pull request there.
    if (offered && answer.response.status === 403 && noted !== 'rate-limited') {
      return {kind: 'missing'}
    }
    if (noted === 'rate-limited' || !answer.response.ok) {
      return {kind: 'unavailable'}
    }

    if (isPrivateRepositoryAnswer(answer.data)) {
      return {kind: 'missing'}
    }
    const pull = parseGitHubPullRequest(answer.data)
    return isNullish(pull) ? {kind: 'unavailable'} : {kind: 'found', pull}
  } finally {
    clearTimeout(timer)
  }
}

interface NoteAnswerParams {
  cache: ResponseCache | undefined
  answer: JSONAnswer | undefined
  offered: boolean
}

// What an answer says about the app's budget, remembered for every later
// caller at this edge; nothing when GitHub gave no answer.
function noteAnswer({cache, answer, offered}: NoteAnswerParams) {
  return isNullish(answer)
    ? Promise.resolve(undefined)
    : noteAppBudgetAnswer({cache, response: answer.response, offered})
}

interface FetchJSONParams {
  url: string
  fetcher: GitHubFetch
  token: string | undefined
  signal: AbortSignal
}

interface JSONAnswer {
  response: Response
  // The parsed body of a successful answer; a failure's body is discarded.
  data: unknown
}

// The response and, for a successful answer, the parsed body -- read under the
// caller's deadline, since a body can stall after its headers arrive. Undefined
// for a network failure, an abort, or a body that is not JSON: all of them
// "GitHub had no answer", never "the pull request is missing".
async function fetchJSON({
  url,
  fetcher,
  token,
  signal,
}: FetchJSONParams): Promise<JSONAnswer | undefined> {
  try {
    const response = await fetcher(url, {
      cache: 'no-store',
      headers: createHeaders(token),
      signal,
    })
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined)
      return {response, data: undefined}
    }
    return {response, data: await response.json()}
  } catch {
    return undefined
  }
}

interface UntilAbortedParams<T> {
  promise: Promise<T>
  signal: AbortSignal
}

// The token mint has no deadline of its own; the lookup stops waiting at its
// deadline and the mint goes on for later lookups.
function untilAborted<T>({promise, signal}: UntilAbortedParams<T>): Promise<T | undefined> {
  if (signal.aborted) {
    return Promise.resolve(undefined)
  }
  return new Promise((resolve) => {
    signal.addEventListener(
      'abort',
      () => {
        resolve(undefined)
      },
      {once: true},
    )
    promise.then(resolve, () => {
      resolve(undefined)
    })
  })
}

function createHeaders(token: string | undefined): Record<string, string> {
  return createGitHubHeaders({
    media: 'json',
    authorization: isNullish(token) ? undefined : {kind: 'token', token},
  })
}

function isPrivateRepositoryAnswer(data: unknown): boolean {
  const base = isRecord(data) ? data.base : undefined
  const repo = isRecord(base) ? base.repo : undefined
  return isRecord(repo) && repo.private === true
}

function parseGitHubPullRequest(data: unknown): PublicPullRequest | undefined {
  if (!isRecord(data) || typeof data.title !== 'string') {
    return undefined
  }

  const user = data.user
  return {
    title: data.title,
    author: isRecord(user) ? readOptionalString(user.login) : undefined,
    state: data.merged === true ? 'merged' : data.state === 'closed' ? 'closed' : 'open',
    draft: data.draft === true,
    additions: readOptionalNumber(data.additions),
    deletions: readOptionalNumber(data.deletions),
    changedFiles: readOptionalNumber(data.changed_files),
  }
}

// A cached lookup is the summary as this module wrote it, so the shape check
// is only a guard against a stale or foreign entry under the same key.
function parseCachedPullRequest(data: unknown): PublicPullRequest | undefined {
  if (!isRecord(data) || typeof data.title !== 'string') {
    return undefined
  }
  return {
    title: data.title,
    author: readOptionalString(data.author),
    state: data.state === 'merged' || data.state === 'closed' ? data.state : 'open',
    draft: data.draft === true,
    additions: readOptionalNumber(data.additions),
    deletions: readOptionalNumber(data.deletions),
    changedFiles: readOptionalNumber(data.changedFiles),
  }
}

// The cache is a nicety, never a dependency: a cache that throws (an origin
// the edge will not key on, a runtime without one) reads as empty.
async function readCachedLookup(
  cache: ResponseCache | undefined,
  key: Request,
): Promise<Exclude<PullRequestLookup, {kind: 'unavailable'}> | undefined> {
  try {
    const cached = await cache?.match(key)
    if (isNullish(cached)) {
      return undefined
    }
    const data: unknown = await cached.json()
    if (!isRecord(data)) {
      return undefined
    }
    if (data.pull === null) {
      return {kind: 'missing'}
    }
    const pull = parseCachedPullRequest(data.pull)
    return isNullish(pull) ? undefined : {kind: 'found', pull}
  } catch {
    return undefined
  }
}

async function writeCachedLookup(
  cache: ResponseCache | undefined,
  key: Request,
  lookup: Exclude<PullRequestLookup, {kind: 'unavailable'}>,
): Promise<void> {
  const maxAge = lookup.kind === 'found' ? HIT_MAX_AGE_SECONDS : MISS_MAX_AGE_SECONDS
  const body = {pull: lookup.kind === 'found' ? lookup.pull : null}
  try {
    await cache?.put(
      key,
      Response.json(body, {headers: {'Cache-Control': `public, max-age=${maxAge}`}}),
    )
  } catch {
    // Nothing to do: the next lookup asks GitHub again.
  }
}
