import {
  createGitHubApiUrl,
  createGitHubHeaders,
  type GitHubAuthorization,
  type GitHubFetch,
} from '@/lib/github-http'
import {
  CODEBERG_HOST,
  createCodebergPageURL,
  createCodebergPatchURL,
  parseCodebergDiffSource,
} from './codeberg-diff-source'
import type {GitHubAccessRemedy} from './github-access-remedy'
import {
  type AppBudgetHold,
  defaultResponseCache,
  noteAppBudgetAnswer,
  type ResponseCache,
  readAppBudgetHold,
} from './github-app-budget'
import {type AppPublicTokenSource, readAppPublicTokenSource} from './github-app-public-token'
import {
  type GitHubAppCredentials,
  type GitHubAuthOptions,
  type GitHubAuthSession,
  resolveGitHubAuth,
  withSetCookieHeaders,
} from './github-auth'
import {
  encodeURLSegment,
  type GitHubDiffSource,
  type GitHubRepo,
  isSameGitHubRepo,
  parseGitHubDiffSource,
  readPullRequestRange,
} from './github-diff-source'
import {diagnoseGitHubAccess} from './github-repo-access'
import {normalizeGitHubPath} from './normalize-github-path'
import {isNullish} from './nullish'

const CACHE_CONTROL = 'no-store'
const EMPTY_PATCH_MESSAGE = 'GitHub returned an empty diff.'
const GITHUB_HOST = 'github.com'
const GITHUB_RAW_DIFF_HOST = 'patch-diff.githubusercontent.com'
const NON_DIFF_RESPONSE_MESSAGE = 'GitHub did not return a diff for this URL.'
const NON_WHITESPACE_PATTERN = /\S/
const URL_DROPPED_CHARACTER_PATTERN = /[\t\n\r]/
const RAW_GITHUB_DIFF_PATH_PATTERN = /^\/raw\/[^/]+\/[^/]+\/pull\/[^/]+\.(?:diff|patch)$/
const UPSTREAM_FAILURE_LOG_MESSAGE = 'diff upstream attempt failed'
const APP_FALLBACK_WITHHELD_LOG_MESSAGE = 'diff app fallback withheld'

const HIDDEN_PATCH_DOMAIN_RULES = [{domainRoot: 'tangled.org', defaultExtension: '.patch'}] as const

export interface DiffRequestOptions {
  // The app's installation token for public reads. A signed-out visitor's diff
  // falls back to GitHub's API with it, at the app's rate limit and not the
  // anonymous limit of the Worker's address. Read from the worker env when not
  // given.
  appToken?: AppPublicTokenSource
  // The app's client id and secret, only to refresh a signed-in visitor's
  // token. Read from the worker env when not given.
  credentials?: GitHubAppCredentials
  fetch?: GitHubFetch
  readAccounts?: GitHubAuthOptions['readAccounts']
  // Where the edge remembers GitHub's verdicts on the app's token, shared
  // with the share-card lookup so both back off together. The Workers cache
  // when not given.
  cache?: ResponseCache
}

// How a GitHub API attempt identifies itself: as the signed-in visitor, whose
// token also reaches private repositories, or as the app, whose token reads
// public data only. The app's token is asked for only when its attempt is due.
type GitHubAPIAuth = {kind: 'visitor'; token: string} | {kind: 'app'}

type GitHubAPIAuthKind = GitHubAPIAuth['kind']

interface DirectPatchFetchTarget {
  kind?: 'direct'
  // Whose credentials the attempt carries, if any. An app-authenticated
  // attempt spends the shared budget, so it waits on the budget's holds.
  auth?: GitHubAPIAuthKind
  label?: string
  patchURL: string
  requestHeaders?: Record<string, string>
  // Set on a fallback that can see no more than the attempt before it could:
  // after a 404 it is skipped, since the diff is missing or private either way.
  skipAfterNotFound?: boolean
  sourceURL?: string
}

interface GitHubPullPatchFetchTarget {
  kind: 'github-pull'
  auth: GitHubAPIAuthKind
  // Absent until an app attempt gets the app's token.
  authorization?: GitHubAuthorization
  compareLabel: string
  label?: string
  pullURL: string
  repo: GitHubRepo
  requestHeaders: Record<string, string>
  skipAfterNotFound?: boolean
  sourceURL: string
}

type PatchFetchTarget = DirectPatchFetchTarget | GitHubPullPatchFetchTarget

interface ResolvedPatchRequest extends DirectPatchFetchTarget {
  fallbacks?: PatchFetchTarget[]
}

interface PatchFetchResult {
  response: Response
  target: DirectPatchFetchTarget
}

// The signed-in viewer, carried down the fetch chain so a failure can be
// diagnosed against the same identity that made the attempt.
interface DiffViewerAuth {
  login?: string
  token?: string
}

interface PatchFailure {
  message: string
  remedy?: GitHubAccessRemedy
  status: number
}

// Validates the accepted path or URL, normalizes it to a raw diff URL, and
// returns a streaming proxy response so the client can render files as they
// arrive instead of waiting for the full patch text. GitHub auth comes from
// the signed-in session cookie, never from the client request itself.
export async function handleDiffRequest(
  request: Request,
  options: DiffRequestOptions = {},
): Promise<Response> {
  const auth = await resolveGitHubAuth(request, options)
  const response = await createDiffResponse({
    request,
    session: auth.session,
    appToken: options.appToken ?? readAppPublicTokenSource(),
    fetcher: options.fetch ?? fetch,
    cache: options.cache ?? defaultResponseCache(),
  })
  return withSetCookieHeaders(response, auth.setCookieHeaders)
}

interface CreateDiffResponseParams {
  request: Request
  session: GitHubAuthSession | undefined
  appToken: AppPublicTokenSource | undefined
  fetcher: GitHubFetch
  cache: ResponseCache | undefined
}

async function createDiffResponse({
  request,
  session,
  appToken,
  fetcher,
  cache,
}: CreateDiffResponseParams): Promise<Response> {
  const searchParams = new URL(request.url).searchParams
  const path = searchParams.get('path')
  const domain = searchParams.get('domain')
  const url = searchParams.get('url')
  const token = session?.accessToken
  const apiAuth = resolveGitHubAPIAuth({token, appToken})

  if (isNullish(path) && isNullish(url)) {
    return createErrorResponse({message: 'Path or URL parameter is required', status: 400})
  }

  try {
    // The client normally sends only the GitHub-relative path, but GitHub also
    // exposes raw PR diffs through patch-diff.githubusercontent.com. Tangled
    // and Codeberg paths use an explicit domain query parameter and are
    // normalized to their patch endpoint.
    const patchRequest = resolvePatchRequest({path, domain, url, apiAuth})
    if (isNullish(patchRequest)) {
      return createErrorResponse({message: 'Invalid GitHub patch URL format', status: 400})
    }

    return await createPatchStreamResponse({
      patchRequest,
      requestSignal: request.signal,
      viewer: {login: session?.login, token},
      appToken,
      fetcher,
      cache,
    })
  } catch (error) {
    return createErrorResponse({
      message: error instanceof Error ? error.message : 'Unknown error',
      status: 500,
    })
  }
}

interface ResolveGitHubAPIAuthParams {
  token: string | undefined
  appToken: AppPublicTokenSource | undefined
}

// A signed-in visitor's token sees everything their account can; everyone else
// borrows the app's token, when configured, so a public diff has a second
// route off the anonymous lane.
function resolveGitHubAPIAuth({
  token,
  appToken,
}: ResolveGitHubAPIAuthParams): GitHubAPIAuth | undefined {
  if (!isNullish(token)) {
    return {kind: 'visitor', token}
  }
  if (!isNullish(appToken)) {
    return {kind: 'app'}
  }
  return undefined
}

interface ResolvePatchRequestParams {
  path: string | null
  domain: string | null
  url: string | null
  apiAuth: GitHubAPIAuth | undefined
}

// Resolves the accepted URL shapes to the exact upstream URL to fetch. Most
// callers send a GitHub-relative path, but this also permits GitHub's raw PR
// diff host, Tangled patch URLs, and Codeberg diff URLs without becoming a
// general URL fetcher.
function resolvePatchRequest({
  path,
  domain,
  url,
  apiAuth,
}: ResolvePatchRequestParams): ResolvedPatchRequest | undefined {
  if (!isNullish(url)) {
    return resolvePatchURLInput(url, apiAuth)
  }

  if (isNullish(path)) {
    return undefined
  }

  if (!isNullish(domain)) {
    return resolveDomainPatchRequest(domain, path)
  }

  return resolvePatchURLInput(path, apiAuth)
}

function resolvePatchURLInput(
  input: string,
  apiAuth: GitHubAPIAuth | undefined,
): ResolvedPatchRequest | undefined {
  // The URL parser drops tabs and line breaks without an error, so a ref with
  // one would fetch a different ref.
  if (URL_DROPPED_CHARACTER_PATTERN.test(input)) {
    return undefined
  }

  if (input.startsWith('/')) {
    return resolveGitHubPatchRequest(input, apiAuth)
  }

  let parsedURL: URL
  try {
    parsedURL = new URL(input)
  } catch {
    return undefined
  }

  if (!isAllowedHttpsUrl(parsedURL)) {
    return undefined
  }

  if (parsedURL.hostname === GITHUB_HOST) {
    return resolveGitHubPatchRequest(parsedURL.pathname, apiAuth)
  }

  if (
    parsedURL.hostname === GITHUB_RAW_DIFF_HOST &&
    RAW_GITHUB_DIFF_PATH_PATTERN.test(parsedURL.pathname)
  ) {
    const gitHubPath = parsedURL.pathname.slice('/raw'.length)
    const publicRequest: ResolvedPatchRequest = {
      label: 'public patch-diff URL',
      patchURL: parsedURL.href,
      sourceURL: createGitHubSourceURL(gitHubPath),
    }
    return isNullish(apiAuth)
      ? publicRequest
      : {...publicRequest, fallbacks: resolveGitHubFallbacks(gitHubPath, apiAuth)}
  }

  return resolveDomainPatchRequest(parsedURL.hostname, parsedURL.pathname)
}

function resolveDomainPatchRequest(domain: string, path: string): ResolvedPatchRequest | undefined {
  if (domain === CODEBERG_HOST) {
    return resolveCodebergPatchRequest(path)
  }

  const patchURL = resolveDomainPatchURL(domain, path)
  return isNullish(patchURL) ? undefined : {patchURL, sourceURL: patchURL}
}

function resolveCodebergPatchRequest(path: string): ResolvedPatchRequest | undefined {
  const pathWithLeadingSlash = path.startsWith('/') ? path : `/${path}`
  const source = parseCodebergDiffSource(pathWithLeadingSlash)
  if (isNullish(source)) {
    return undefined
  }

  return {
    label: `public codeberg.org ${source.kind} diff`,
    patchURL: createCodebergPatchURL(source),
    sourceURL: createCodebergPageURL(source),
  }
}

function resolveGitHubPatchRequest(
  path: string,
  apiAuth: GitHubAPIAuth | undefined,
): ResolvedPatchRequest | undefined {
  const patchURL = resolveGitHubPath(path)
  if (isNullish(patchURL)) {
    return undefined
  }

  const publicRequest: ResolvedPatchRequest = {
    label: 'public github.com diff URL',
    patchURL,
    // Carried even on the unauthenticated attempt so a failure can still be
    // traced back to a repository, which is what makes "sign in and grant
    // access" answerable for signed-out visitors.
    sourceURL: createGitHubSourceURL(path),
  }
  return isNullish(apiAuth)
    ? publicRequest
    : {...publicRequest, fallbacks: resolveGitHubFallbacks(path, apiAuth)}
}

// What to try once the public route fails. A visitor's token also works on
// github.com itself, so their chain retries the same route signed in before
// turning to the API. The app's credentials work on the API alone, and see only
// public data, so their one attempt is not worth spending after a 404.
function resolveGitHubFallbacks(path: string, apiAuth: GitHubAPIAuth): PatchFetchTarget[] {
  const webRequest =
    apiAuth.kind === 'visitor'
      ? resolveAuthenticatedGitHubWebPatchRequest(path, apiAuth.token)
      : undefined
  return [webRequest, resolveGitHubAPIPatchRequest(path, apiAuth)].filter(isPatchFetchTarget)
}

function resolveAuthenticatedGitHubWebPatchRequest(
  path: string,
  token: string,
): DirectPatchFetchTarget | undefined {
  const patchURL = resolveGitHubPath(path)
  if (isNullish(patchURL)) {
    return undefined
  }
  return {
    auth: 'visitor',
    label: 'authenticated github.com diff URL',
    patchURL,
    requestHeaders: createGitHubHeaders({authorization: {kind: 'token', token}}),
  }
}

function resolveGitHubAPIPatchRequest(
  path: string,
  apiAuth: GitHubAPIAuth,
): PatchFetchTarget | undefined {
  const normalizedPath = normalizeGitHubPath(path)
  const source = parseGitHubDiffSource(normalizedPath)
  if (isNullish(source)) {
    return undefined
  }

  const sourceURL = createGitHubSourceURL(path)
  const authorization = toGitHubAuthorization(apiAuth)
  const labelPrefix = apiAuth.kind === 'visitor' ? 'authenticated' : 'app-authenticated'
  const skipAfterNotFound = apiAuth.kind === 'app'
  if (source.kind === 'pull') {
    return {
      kind: 'github-pull',
      auth: apiAuth.kind,
      authorization,
      compareLabel: `${labelPrefix} pull compare diff API`,
      label: `${labelPrefix} pull metadata`,
      pullURL: createGitHubDiffApiUrl(source),
      repo: source.repo,
      requestHeaders: createGitHubHeaders({media: 'json', authorization}),
      skipAfterNotFound,
      sourceURL,
    }
  }

  return {
    auth: apiAuth.kind,
    label: `${labelPrefix} ${source.kind} diff API`,
    patchURL: createGitHubDiffApiUrl(source),
    requestHeaders: createGitHubHeaders({media: 'diff', authorization}),
    skipAfterNotFound,
    sourceURL,
  }
}

function isPatchFetchTarget(target: PatchFetchTarget | undefined): target is PatchFetchTarget {
  return !isNullish(target)
}

function resolveDomainPatchURL(domain: string, path: string): string | undefined {
  const domainRule = getHiddenPatchDomainRule(domain)
  if (isNullish(domainRule)) {
    return undefined
  }

  const pathWithLeadingSlash = path.startsWith('/') ? path : `/${path}`
  const url = new URL(`https://${domainRule.hostname}`)
  const normalizedPath = pathWithLeadingSlash.replace(/\/+$/, '')
  url.pathname = normalizedPath === '' ? '/' : normalizedPath
  if (!url.pathname.endsWith(domainRule.defaultExtension)) {
    url.pathname += domainRule.defaultExtension
  }

  return url.href
}

function getHiddenPatchDomainRule(
  domain: string,
): {defaultExtension: string; hostname: string} | undefined {
  let hostname: string
  try {
    hostname = new URL(`https://${domain}`).hostname
  } catch {
    return undefined
  }

  for (const domainRule of HIDDEN_PATCH_DOMAIN_RULES) {
    if (hostname === domainRule.domainRoot || hostname.endsWith(`.${domainRule.domainRoot}`)) {
      return {defaultExtension: domainRule.defaultExtension, hostname}
    }
  }

  return undefined
}

function resolveGitHubPath(path: string): string | undefined {
  if (path === '/') {
    return undefined
  }

  let patchPath = normalizeGitHubPath(path)
  if (patchPath === '/') {
    return undefined
  }

  if (!patchPath.endsWith('.patch') && !patchPath.endsWith('.diff')) {
    patchPath += '.diff'
  }

  return createGitHubURL(patchPath)
}

// The human-facing github.com URL a patch attempt stands for, which is what the
// access diagnosis parses back into an owner, repository, and diff source.
function createGitHubSourceURL(path: string): string {
  return createGitHubURL(removeDiffExtension(normalizeGitHubPath(path)))
}

// The pathname setter escapes `#`, `?` and non-ASCII characters and keeps an
// existing `%XX` as written. So a ref with a raw `#` and a ref with `%23` get
// the same URL, and the URL is safe in a response header.
function createGitHubURL(path: string): string {
  const url = new URL(`https://${GITHUB_HOST}`)
  url.pathname = path
  return url.href
}

function removeDiffExtension(path: string): string {
  if (path.endsWith('.patch')) {
    return path.slice(0, -'.patch'.length)
  }

  if (path.endsWith('.diff')) {
    return path.slice(0, -'.diff'.length)
  }

  return path
}

function isAllowedHttpsUrl(url: URL): boolean {
  return url.protocol === 'https:' && url.port === '' && url.username === '' && url.password === ''
}

function createGitHubDiffApiUrl(source: GitHubDiffSource): string {
  switch (source.kind) {
    case 'pull':
      return createGitHubApiUrl({
        path: `/repos/${encodeURLSegment(source.repo.owner)}/${encodeURLSegment(source.repo.repo)}/pulls/${encodeURLSegment(source.number)}`,
      })
    case 'commit':
      return createGitHubApiUrl({
        path: `/repos/${encodeURLSegment(source.repo.owner)}/${encodeURLSegment(source.repo.repo)}/commits/${encodeURLSegment(source.sha)}`,
      })
    case 'compare':
      return createGitHubApiUrl({
        path: `/repos/${encodeURLSegment(source.repo.owner)}/${encodeURLSegment(source.repo.repo)}/compare/${encodeURLSegment(source.range)}`,
      })
    default:
      return source satisfies never
  }
}

function toGitHubAuthorization(apiAuth: GitHubAPIAuth): GitHubAuthorization | undefined {
  return apiAuth.kind === 'visitor' ? {kind: 'token', token: apiAuth.token} : undefined
}

function withAppToken(target: PatchFetchTarget, token: string): PatchFetchTarget {
  const authorization: GitHubAuthorization = {kind: 'token', token}
  return target.kind === 'github-pull'
    ? {
        ...target,
        authorization,
        requestHeaders: createGitHubHeaders({media: 'json', authorization}),
      }
    : {...target, requestHeaders: createGitHubHeaders({media: 'diff', authorization})}
}

interface TextResponseOptions {
  status?: number
  sourceURL?: string
}

// Serves local patch fixtures through the same response path as GitHub data,
// while rejecting empty files so the viewer does not enter a silent no-op
// state.
function createPatchTextResponse(
  patchText: string,
  options: Omit<TextResponseOptions, 'status'>,
): Response {
  if (!NON_WHITESPACE_PATTERN.test(patchText)) {
    return createErrorResponse({message: EMPTY_PATCH_MESSAGE, status: 422})
  }

  return createTextResponse(patchText, options)
}

interface CreatePatchStreamResponseParams {
  patchRequest: ResolvedPatchRequest
  requestSignal: AbortSignal
  viewer: DiffViewerAuth
  appToken: AppPublicTokenSource | undefined
  fetcher: GitHubFetch
  cache: ResponseCache | undefined
}

// Validates the upstream response before opening the client-facing stream so
// GitHub HTML pages and redirects become small text errors instead of framework
// error documents. Each failed attempt is logged and the next fallback tried;
// only the last one is explained to the visitor. An app-authenticated attempt
// spends the shared budget, so it waits on the budget's holds and reports its
// answer back for the next caller.
async function createPatchStreamResponse({
  patchRequest,
  requestSignal,
  viewer,
  appToken,
  fetcher,
  cache,
}: CreatePatchStreamResponseParams): Promise<Response> {
  const upstreamController = new AbortController()
  const abortUpstream = () => {
    upstreamController.abort()
  }
  requestSignal.addEventListener('abort', abortUpstream, {once: true})
  // Read once per request, and only once an app-authenticated fallback is due.
  let budgetHold: Promise<AppBudgetHold | undefined> | undefined
  const readBudgetHold = () => {
    budgetHold ??= readAppBudgetHold({cache})
    return budgetHold
  }

  const fallbackRequests = [...(patchRequest.fallbacks ?? [])]
  // Each attempt that fails hands over to the next fallback, in order.
  const attempt = async (target: PatchFetchTarget): Promise<PatchAttempt> => {
    let fetchResult: Awaited<ReturnType<typeof fetchPatchTarget>>
    try {
      fetchResult = await fetchPatchTarget({target, signal: upstreamController.signal, fetcher})
    } catch (error) {
      // A visitor leaving mid-fetch aborts the upstream too; that is not GitHub's failure.
      if (!requestSignal.aborted) {
        logUpstreamFailure({target, viewer, error})
      }
      const fallbackRequest = await takeNextFallback({
        queue: fallbackRequests,
        readBudgetHold,
        appToken,
      })
      if (!isNullish(fallbackRequest)) {
        return attempt(fallbackRequest)
      }
      return {
        ok: false,
        errorResponse: createErrorResponse({message: 'Failed to fetch patch.', status: 502}),
      }
    }

    const {response, target: responseTarget} = fetchResult
    if (responseTarget.auth === 'app') {
      await noteAppBudgetAnswer({cache, response, offered: true})
    }

    const failure = readPatchResponseFailure(response, responseTarget)
    if (isNullish(failure)) {
      return {ok: true, response, target: responseTarget}
    }

    logUpstreamFailure({target: responseTarget, viewer, response})
    const fallbackRequest = await takeNextFallback({
      queue: fallbackRequests,
      upstreamStatus: response.status,
      readBudgetHold,
      appToken,
    })
    if (!isNullish(fallbackRequest)) {
      await response.body?.cancel().catch(() => {})
      return attempt(fallbackRequest)
    }
    return {
      ok: false,
      errorResponse: createErrorResponse({
        ...(await explainPatchFailure({
          failure,
          response,
          target: responseTarget,
          viewer,
          fetcher,
        })),
        sourceURL: responseTarget.sourceURL ?? responseTarget.patchURL,
      }),
    }
  }

  const patchAttempt = await attempt(patchRequest)
  if (!patchAttempt.ok) {
    requestSignal.removeEventListener('abort', abortUpstream)
    return patchAttempt.errorResponse
  }
  const {response, target: responseTarget} = patchAttempt

  const options = {
    sourceURL: responseTarget.sourceURL ?? responseTarget.patchURL,
  } satisfies Omit<TextResponseOptions, 'status'>

  const responseBody = response.body
  if (isNullish(responseBody)) {
    try {
      const patchText = await response.text()
      return createPatchTextResponse(patchText, options)
    } finally {
      requestSignal.removeEventListener('abort', abortUpstream)
    }
  }

  // Reads GitHub only when the client asks for more, so a slow client does not
  // make the Worker hold the rest of the diff in memory.
  const reader = responseBody.getReader()
  let sawContent = false
  const stopListening = () => {
    requestSignal.removeEventListener('abort', abortUpstream)
  }
  // The stream does not call pull again after a pull that enqueues nothing,
  // so an empty chunk reads on to the next one.
  const pullNextChunk = async (
    controller: ReadableStreamDefaultController<Uint8Array>,
  ): Promise<void> => {
    const result = await reader.read()
    if (result.done) {
      stopListening()
      if (sawContent) {
        controller.close()
      } else {
        controller.error(new Error(EMPTY_PATCH_MESSAGE))
      }
      return
    }
    if (result.value.byteLength === 0) {
      await pullNextChunk(controller)
      return
    }
    sawContent = true
    controller.enqueue(result.value)
  }
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        await pullNextChunk(controller)
      } catch (error) {
        stopListening()
        controller.error(error)
      }
    },
    async cancel(reason) {
      abortUpstream()
      stopListening()
      await reader.cancel(reason).catch(() => {})
    },
  })

  return createTextResponse(stream, options)
}

type PatchAttempt =
  | {ok: true; response: Response; target: DirectPatchFetchTarget}
  | {ok: false; errorResponse: Response}

interface TakeNextFallbackParams {
  queue: PatchFetchTarget[]
  // What the failed attempt answered; nothing when it did not answer at all.
  upstreamStatus?: number
  readBudgetHold: () => Promise<AppBudgetHold | undefined>
  appToken: AppPublicTokenSource | undefined
}

// The next fallback worth trying: one that can only repeat a 404 is passed
// over, and so is one that would spend the app's budget while a hold is on it
// or that gets no app token.
async function takeNextFallback({
  queue,
  upstreamStatus,
  readBudgetHold,
  appToken,
}: TakeNextFallbackParams): Promise<PatchFetchTarget | undefined> {
  const next = queue.shift()
  if (isNullish(next)) {
    return undefined
  }
  if (upstreamStatus === 404 && next.skipAfterNotFound === true) {
    return takeNextFallback({queue, upstreamStatus, readBudgetHold, appToken})
  }
  if (next.auth !== 'app') {
    return next
  }
  const hold = await readBudgetHold()
  const token = isNullish(hold) ? await appToken?.() : undefined
  if (!isNullish(token)) {
    return withAppToken(next, token)
  }
  logAppFallbackWithheld({target: next, hold: hold ?? 'no-token'})
  return takeNextFallback({queue, upstreamStatus, readBudgetHold, appToken})
}

interface FetchPatchTargetParams<T extends PatchFetchTarget> {
  target: T
  signal: AbortSignal
  fetcher: GitHubFetch
}

function fetchPatchTarget({
  target,
  signal,
  fetcher,
}: FetchPatchTargetParams<PatchFetchTarget>): Promise<PatchFetchResult> {
  if (target.kind === 'github-pull') {
    return fetchGitHubPullPatchTarget({target, signal, fetcher})
  }

  return fetchDirectPatchTarget({target, signal, fetcher})
}

async function fetchDirectPatchTarget({
  target,
  signal,
  fetcher,
}: FetchPatchTargetParams<DirectPatchFetchTarget>): Promise<PatchFetchResult> {
  const response = await fetcher(target.patchURL, {
    cache: 'no-store',
    headers: {...createGitHubHeaders({}), ...target.requestHeaders},
    signal,
  })
  return {response, target}
}

async function fetchGitHubPullPatchTarget({
  target,
  signal,
  fetcher,
}: FetchPatchTargetParams<GitHubPullPatchFetchTarget>): Promise<PatchFetchResult> {
  const pullResponse = await fetcher(target.pullURL, {
    cache: 'no-store',
    headers: {...createGitHubHeaders({}), ...target.requestHeaders},
    signal,
  })

  const pullTarget: DirectPatchFetchTarget = {
    auth: target.auth,
    label: target.label,
    patchURL: target.pullURL,
    requestHeaders: target.requestHeaders,
    sourceURL: target.sourceURL,
  }
  if (!pullResponse.ok) {
    return {response: pullResponse, target: pullTarget}
  }

  const range = readPullRequestRange({data: await pullResponse.json(), urlRepo: target.repo})
  if (isNullish(range)) {
    return {
      response: new Response('GitHub pull response did not include refs.', {
        status: 502,
      }),
      target: pullTarget,
    }
  }

  const {baseSha, headSha, baseRepo: compareBaseRepo, headRepo: compareHeadRepo} = range
  const compareRange = isSameGitHubRepo(compareBaseRepo, compareHeadRepo)
    ? `${baseSha}...${headSha}`
    : `${compareBaseRepo.owner}:${baseSha}...${compareHeadRepo.owner}:${headSha}`

  return fetchDirectPatchTarget({
    target: {
      auth: target.auth,
      patchURL: createGitHubApiUrl({
        path: `/repos/${encodeURLSegment(compareBaseRepo.owner)}/${encodeURLSegment(compareBaseRepo.repo)}/compare/${encodeURLSegment(compareRange)}`,
      }),
      label: target.compareLabel,
      requestHeaders: createGitHubHeaders({media: 'diff', authorization: target.authorization}),
      sourceURL: target.sourceURL,
    },
    signal,
    fetcher,
  })
}

// What went wrong at the transport level, before anyone is asked why: a status,
// a body that is not a diff, or a diff with nothing in it.
function readPatchResponseFailure(
  response: Response,
  target: DirectPatchFetchTarget,
): PatchFailure | undefined {
  if (!response.ok) {
    return {
      status: response.status >= 400 ? response.status : 502,
      message: `Failed to fetch patch from ${target.label ?? 'upstream'}: ${describeStatus(response)}.`,
    }
  }

  const contentType = response.headers.get('Content-Type')
  if (isNullish(contentType) || !isDiffContentType(contentType)) {
    return {status: 415, message: NON_DIFF_RESPONSE_MESSAGE}
  }

  if (response.headers.get('Content-Length') === '0') {
    return {status: 422, message: EMPTY_PATCH_MESSAGE}
  }

  return undefined
}

interface ExplainPatchFailureParams {
  failure: PatchFailure
  response: Response
  target: DirectPatchFetchTarget
  viewer: DiffViewerAuth
  fetcher: GitHubFetch
}

// Turns the last attempt's failure on a github.com source into something the
// visitor can act on. A diagnosed access failure replaces the transport-level
// message wholesale: it names the actual obstacle and carries the step out of
// it, where "authenticated pull metadata: 404 Not Found" only names the
// attempt. Asked once, of the final attempt, since the answer for an earlier
// one is discarded.
async function explainPatchFailure({
  failure,
  response,
  target,
  viewer,
  fetcher,
}: ExplainPatchFailureParams): Promise<PatchFailure> {
  if (response.ok || isOtherHostSource(target.sourceURL)) {
    return failure
  }

  const source = readGitHubSourceFromURL(target.sourceURL)
  const accessFailure = await diagnoseGitHubAccess({
    fetch: fetcher,
    login: viewer.login,
    source,
    status: failure.status,
    token: viewer.token,
  })
  if (!isNullish(accessFailure)) {
    return {...accessFailure, status: failure.status}
  }

  const anonymousFailure = describeAnonymousUpstreamFailure({response, source, viewer})
  return isNullish(anonymousFailure) ? failure : {...anonymousFailure, status: failure.status}
}

interface DescribeAnonymousUpstreamFailureParams {
  response: Response
  source: GitHubDiffSource | undefined
  viewer: DiffViewerAuth
}

// GitHub turning away a signed-out request with an outage-shaped status is not
// the last word on the diff: a signed-in visitor's request travels routes the
// anonymous one cannot, and gets through when this one does not. So the panel
// offers the sign-in rather than a bare status. Only for GitHub sources, since
// signing in does nothing for a tangled.org patch.
function describeAnonymousUpstreamFailure({
  response,
  source,
  viewer,
}: DescribeAnonymousUpstreamFailureParams): Omit<PatchFailure, 'status'> | undefined {
  if (!isNullish(viewer.token) || isNullish(source)) {
    return undefined
  }
  if (response.status !== 429 && response.status < 500) {
    return undefined
  }
  return {
    message: `GitHub turned away the anonymous request for this diff with ${describeStatus(response)}. Signing in with GitHub requests it with your account instead.`,
    remedy: {kind: 'sign-in'},
  }
}

// The status with its reason phrase when the upstream sent one; HTTP/2 carries
// none, and "503 " reads like a typo.
function describeStatus(response: Response): string {
  return response.statusText === ''
    ? String(response.status)
    : `${response.status} ${response.statusText}`
}

interface LogUpstreamFailureParams {
  target: PatchFetchTarget
  viewer: DiffViewerAuth
  response?: Response
  error?: unknown
}

// One structured line per failed attempt, for Workers Logs: which route was
// tried as whom, what GitHub answered, and its throttling headers, so the next
// signed-out 503 can be told from a rate limit without reproducing it. A handled
// failure is not an exception, so nothing else records it.
function logUpstreamFailure({target, viewer, response, error}: LogUpstreamFailureParams): void {
  console.warn(UPSTREAM_FAILURE_LOG_MESSAGE, {
    target: target.label ?? 'upstream',
    url: target.kind === 'github-pull' ? target.pullURL : target.patchURL,
    source: target.sourceURL,
    signedIn: !isNullish(viewer.token),
    status: response?.status,
    retryAfter: response?.headers.get('retry-after') ?? undefined,
    rateLimitRemaining: response?.headers.get('x-ratelimit-remaining') ?? undefined,
    rateLimitReset: response?.headers.get('x-ratelimit-reset') ?? undefined,
    error: isNullish(error) ? undefined : describeError(error),
  })
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error'
}

interface LogAppFallbackWithheldParams {
  target: PatchFetchTarget
  hold: AppBudgetHold | 'no-token'
}

// The line behind a signed-out failure with no fallback attempt on record: the
// app's budget was on hold, or GitHub gave no app token, and this is why.
function logAppFallbackWithheld({target, hold}: LogAppFallbackWithheldParams): void {
  console.warn(APP_FALLBACK_WITHHELD_LOG_MESSAGE, {
    target: target.label ?? 'upstream',
    source: target.sourceURL,
    hold,
  })
}

// The diagnosis asks GitHub about the visitor and the repository, which says
// nothing about a diff from another host such as codeberg.org.
function isOtherHostSource(sourceURL: string | undefined): boolean {
  return !isNullish(sourceURL) && new URL(sourceURL).hostname !== GITHUB_HOST
}

function readGitHubSourceFromURL(sourceURL: string | undefined): GitHubDiffSource | undefined {
  if (isNullish(sourceURL)) {
    return undefined
  }

  try {
    const url = new URL(sourceURL)
    if (url.hostname !== GITHUB_HOST) {
      return undefined
    }
    return parseGitHubDiffSource(url.pathname)
  } catch {
    return undefined
  }
}

function isDiffContentType(contentType: string): boolean {
  const normalizedContentType = contentType.toLowerCase()
  return (
    normalizedContentType.startsWith('text/plain') ||
    (normalizedContentType.includes('application/vnd.github') &&
      normalizedContentType.includes('diff'))
  )
}

// Centralizes text response headers for both stream and error bodies. Diff
// responses are intentionally not cached in the browser because cached 100MB+
// responses can replay poorly and delay the first useful diff bytes.
function createTextResponse(
  body: string | ReadableStream<Uint8Array>,
  {status = 200, sourceURL}: TextResponseOptions = {},
): Response {
  const headers = new Headers({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': CACHE_CONTROL,
    Vary: 'Cookie',
  })
  if (!isNullish(sourceURL)) {
    headers.set('X-Patch-Source', sourceURL)
  }
  return new Response(body, {
    status,
    headers,
  })
}

// Failures answer in JSON so the viewer can render the way out as a button
// rather than as one more sentence of prose the reader has to act on manually.
function createErrorResponse({
  message,
  remedy,
  sourceURL,
  status,
}: PatchFailure & {sourceURL?: string}): Response {
  const headers = new Headers({'Cache-Control': CACHE_CONTROL, Vary: 'Cookie'})
  if (!isNullish(sourceURL)) {
    headers.set('X-Patch-Source', sourceURL)
  }
  return Response.json({message, remedy}, {status, headers})
}
