import {expect, test, vi} from 'vitest'
import {SEARCH_PAGE_SIZE} from '@/diffs/lib/github-pull-request-search'
import {
  createMemoryReviewRunStore,
  type FinishReviewRunParams,
  type ReviewRun,
  type ReviewRunStore,
} from '@/reviews/lib/review-run-store'

import {INBOX_REASONS} from './inbox-item'
import {handleInboxListRequest} from './inbox-list'

const INBOX_URL = 'https://revision.city/api/inbox'
const SEARCH_BASE_QUERY = 'is:pr is:open archived:false '
const TOKEN_URL = 'https://github.com/login/oauth/access_token'

// fetch by call signature only: lib.dom types `typeof fetch` with a required static `preconnect`,
// which a plain stub cannot satisfy.
type FetchLike = (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>

const sessionCookie = (session: Record<string, unknown>): string =>
  `diffs-github-auth=${encodeURIComponent(JSON.stringify({login: 'test-user', ...session}))}`

// No expiry, so the sign-in check never asks GitHub for a new token.
const SESSION_COOKIE = sessionCookie({accessToken: 'ghu_token'})
const EXPIRED_SESSION_COOKIE = sessionCookie({
  accessToken: 'ghu_old',
  accessTokenExpiresAt: 0,
  refreshToken: 'ghr_refresh',
})

const searchItem = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  number: 1,
  title: 'Fix the widget',
  updated_at: '2026-11-18T10:00:00Z',
  draft: false,
  user: {login: 'someone'},
  assignees: [],
  repository_url: 'https://api.github.com/repos/test-user/widgets',
  ...overrides,
})

const searchPage = (...items: Record<string, unknown>[]) => ({total_count: items.length, items})

type RequestedReviewerAnswer = {login: string} | {combinedSlug: string}

interface GitHubStub {
  // Search answers by the qualifiers that follow the shared base query.
  searches?: Record<string, unknown>
  answerOtherSearch?: (qualifiers: string) => unknown
  searchStatus?: number
  orgs?: unknown[]
  subscriptions?: unknown[]
  installations?: unknown[]
  // `null`: GitHub gives no answer for that pull request. A pull request that is not here has none.
  requestedReviewersByPullRequestKey?: Record<string, RequestedReviewerAnswer[] | null>
  graphQLStatus?: number
}

const inputHref = (input: Parameters<FetchLike>[0]): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

// `owner/repo#number` of each pull request that a GraphQL request asks for, in the order of its
// aliases `pullRequest0`, `pullRequest1` and so on.
const readAskedPullRequests = (init: Parameters<FetchLike>[1]): string[] => {
  if (typeof init?.body !== 'string') {
    throw new Error('The GraphQL request has no JSON body')
  }
  const {variables}: {variables: Record<string, unknown>} = JSON.parse(init.body)
  return Array.from(
    {length: Object.keys(variables).length / 3},
    (_, index) =>
      `${String(variables[`owner${index}`])}/${String(variables[`name${index}`])}#${String(variables[`number${index}`])}`,
  )
}

const answerReviewRequests = (stub: GitHubStub, init: Parameters<FetchLike>[1]): Response => {
  if (stub.graphQLStatus !== undefined) {
    return Response.json({message: 'blocked'}, {status: stub.graphQLStatus})
  }
  const aliases = readAskedPullRequests(init).map((pullRequest, index) => {
    const requestedReviewers = stub.requestedReviewersByPullRequestKey?.[pullRequest.toLowerCase()]
    const nodes = (requestedReviewers ?? []).map((requestedReviewer) => ({requestedReviewer}))
    return [
      `pullRequest${index}`,
      requestedReviewers === null ? null : {pullRequest: {reviewRequests: {nodes}}},
    ]
  })
  return Response.json({data: Object.fromEntries(aliases)})
}

const stubGitHubFetch = (stub: GitHubStub = {}) =>
  vi.fn<FetchLike>(async (input, init) => {
    const href = inputHref(input)
    if (href === TOKEN_URL) {
      return Response.json({access_token: 'ghu_new', expires_in: 28_800})
    }
    const url = new URL(href)
    if (url.pathname === '/search/issues') {
      if (stub.searchStatus !== undefined) {
        return Response.json({message: 'blocked'}, {status: stub.searchStatus})
      }
      const qualifiers = (url.searchParams.get('q') ?? '').replace(SEARCH_BASE_QUERY, '')
      return Response.json(
        stub.searches?.[qualifiers] ?? stub.answerOtherSearch?.(qualifiers) ?? searchPage(),
      )
    }
    if (url.pathname === '/graphql') {
      return answerReviewRequests(stub, init)
    }
    const lists: Record<string, unknown> = {
      '/user/orgs': stub.orgs ?? [],
      '/user/subscriptions': stub.subscriptions ?? [],
      '/user/installations': {installations: stub.installations ?? []},
    }
    return Response.json(lists[url.pathname])
  })

const callsTo = (fetchImpl: ReturnType<typeof stubGitHubFetch>, pathname: string) =>
  fetchImpl.mock.calls.filter(([input]) => new URL(inputHref(input)).pathname === pathname)

const searchCount = (fetchImpl: ReturnType<typeof stubGitHubFetch>): number =>
  callsTo(fetchImpl, '/search/issues').length

interface RequestInboxOptions {
  cookie?: string
  reviewRunStore?: ReviewRunStore
  url?: string
  headers?: Record<string, string>
}

const requestInbox = (
  fetchImpl: FetchLike,
  {cookie = SESSION_COOKIE, reviewRunStore, url = INBOX_URL, headers}: RequestInboxOptions = {},
): Promise<Response> =>
  handleInboxListRequest(new Request(url, {headers: {...headers, cookie}}), {
    credentials: {clientId: 'client-id', clientSecret: 'client-secret'},
    fetch: fetchImpl,
    reviewRunStore,
  })

// The body as JSON gives it: the dates of the items are ISO 8601 strings.
interface InboxListJson {
  items: Record<string, unknown>[]
  isTruncated: boolean
}

const readInbox = async (
  stub: GitHubStub,
  options: RequestInboxOptions = {},
): Promise<InboxListJson> => {
  const response = await requestInbox(stubGitHubFetch(stub), options)
  expect(response.status).toBe(200)
  const body: InboxListJson = await response.json()
  return body
}

test('a pull request from three searches comes one time with its reasons in the inbox order', async () => {
  const pullRequest = searchItem({
    number: 7,
    assignees: [{login: 'test-user'}],
    repository_url: 'https://api.github.com/repos/test-org/tools',
  })
  const {items} = await readInbox({
    orgs: [{login: 'test-org'}],
    installations: [{id: 1, account: {login: 'test-org'}, repository_selection: 'all'}],
    searches: {
      'org:test-org': searchPage(pullRequest),
      'assignee:@me': searchPage(pullRequest),
      'review-requested:@me': searchPage(pullRequest),
    },
  })

  expect(items).toEqual([
    {
      owner: 'test-org',
      repo: 'tools',
      number: 7,
      title: 'Fix the widget',
      authorLogin: 'someone',
      updatedAt: '2026-11-18T10:00:00.000Z',
      draft: false,
      assigneeLogins: ['test-user'],
      requestedReviewerLogins: [],
      requestedTeamCombinedSlugs: [],
      reasons: ['review-requested', 'assigned', 'member'],
    },
  ])
})

test('a different letter case in the owner and the repository does not split a pull request', async () => {
  const {items} = await readInbox({
    searches: {
      'review-requested:@me': searchPage(
        searchItem({repository_url: 'https://api.github.com/repos/Test-User/Widgets'}),
      ),
      'user:@me': searchPage(searchItem()),
    },
  })

  expect(items.map((item) => item.reasons)).toEqual([['review-requested', 'owned']])
})

test('the newest update comes first and a pull request with no update time comes last', async () => {
  const {items} = await readInbox({
    searches: {
      'review-requested:@me': searchPage(searchItem({number: 1, updated_at: null})),
      'assignee:@me': searchPage(searchItem({number: 2, updated_at: '2026-11-01T10:00:00Z'})),
      'user:@me': searchPage(searchItem({number: 3, updated_at: '2026-11-18T10:00:00Z'})),
    },
  })

  expect(items.map((item) => item.number)).toEqual([3, 2, 1])
})

interface StoredRun {
  pullRequestKey: string
  startedAt: Date
  result?: Omit<FinishReviewRunParams, 'runId'>
}

const createStoreWithRuns = async (runs: readonly StoredRun[]): Promise<ReviewRunStore> => {
  const store = createMemoryReviewRunStore()
  await Promise.all(
    runs.map(async ({pullRequestKey, startedAt, result}, index) => {
      const runId = `run-${index}`
      await store.start({runId, pullRequestKey, headSha: 'head-sha', checkRunId: index, startedAt})
      if (result !== undefined) {
        await store.finish({runId, ...result})
      }
    }),
  )
  return store
}

const MINUTE_MS = 60 * 1000

const minutesAgo = (minutes: number): Date => new Date(Date.now() - minutes * MINUTE_MS)

test('a pull request with a stored run gets its latest review, and one with no run gets none', async () => {
  const reviewRunStore = await createStoreWithRuns([
    {
      pullRequestKey: 'test-user/widgets#1',
      startedAt: new Date('2026-12-08T10:00:00Z'),
      result: {
        status: 'passed',
        reportedFindingCount: 0,
        finishedAt: new Date('2026-12-08T10:04:00Z'),
      },
    },
    {
      pullRequestKey: 'test-user/widgets#1',
      startedAt: new Date('2026-12-09T10:00:00Z'),
      result: {
        status: 'failed-resolvable',
        reportedFindingCount: 3,
        highestReportedSeverity: 'high',
        finishedAt: new Date('2026-12-09T10:05:00Z'),
      },
    },
  ])
  const {items} = await readInbox(
    {
      searches: {
        'user:@me': searchPage(
          searchItem({number: 1, updated_at: '2026-11-18T10:00:00Z'}),
          searchItem({number: 2, updated_at: '2026-11-17T10:00:00Z'}),
        ),
      },
    },
    {reviewRunStore},
  )

  expect(items.map((item) => item.number)).toEqual([1, 2])
  expect(items[0]?.latestReview).toStrictEqual({
    status: 'failed-resolvable',
    reportedFindingCount: 3,
    highestReportedSeverity: 'high',
    startedAt: '2026-12-09T10:00:00.000Z',
    finishedAt: '2026-12-09T10:05:00.000Z',
  })
  expect(items[1]).not.toHaveProperty('latestReview')
})

test('a review that runs for more than an hour is left out, and a review that runs for a minute is kept', async () => {
  const freshStartedAt = minutesAgo(1)
  const reviewRunStore = await createStoreWithRuns([
    {pullRequestKey: 'test-user/widgets#1', startedAt: minutesAgo(61)},
    {pullRequestKey: 'test-user/widgets#2', startedAt: freshStartedAt},
  ])
  const {items} = await readInbox(
    {
      searches: {
        'user:@me': searchPage(
          searchItem({number: 1, updated_at: '2026-11-18T10:00:00Z'}),
          searchItem({number: 2, updated_at: '2026-11-17T10:00:00Z'}),
        ),
      },
    },
    {reviewRunStore},
  )

  expect(items[0]).not.toHaveProperty('latestReview')
  expect(items[1]?.latestReview).toStrictEqual({
    status: 'in-progress',
    reportedFindingCount: 0,
    startedAt: freshStartedAt.toISOString(),
  })
})

test('a run with a status that the inbox does not show gives no review', async () => {
  const supersededRun: ReviewRun = {
    runId: 'run-1',
    pullRequestKey: 'test-user/widgets#1',
    headSha: 'head-sha',
    checkRunId: 1,
    status: 'superseded',
    reportedFindingCount: 0,
    startedAt: new Date('2026-12-09T10:00:00Z'),
    finishedAt: new Date('2026-12-09T10:01:00Z'),
  }
  const reviewRunStore: ReviewRunStore = {
    ...createMemoryReviewRunStore(),
    listLatest: async () => new Map([[supersededRun.pullRequestKey, supersededRun]]),
  }

  const {items} = await readInbox(
    {searches: {'user:@me': searchPage(searchItem())}},
    {reviewRunStore},
  )

  expect(items).toHaveLength(1)
  expect(items[0]).not.toHaveProperty('latestReview')
})

test('the inbox answers with its items and no reviews when the review runs cannot be read', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const reviewRunStore: ReviewRunStore = {
    ...createMemoryReviewRunStore(),
    listLatest: () => Promise.reject(new Error('D1 is down')),
  }

  const {items} = await readInbox(
    {searches: {'user:@me': searchPage(searchItem())}},
    {reviewRunStore},
  )

  expect(items.map((item) => item.number)).toEqual([1])
  expect(items[0]).not.toHaveProperty('latestReview')
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('Review run store failed'), {
    error: 'Error: D1 is down',
  })
})

test('with no review run store the items have no review', async () => {
  const {items} = await readInbox({searches: {'user:@me': searchPage(searchItem())}})

  expect(items).toHaveLength(1)
  expect(items[0]).not.toHaveProperty('latestReview')
})

test('a pull request gets its requested reviewers beside its review, and one with no answer gets empty lists', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const reviewRunStore = await createStoreWithRuns([
    {pullRequestKey: 'test-user/widgets#1', startedAt: minutesAgo(1)},
  ])
  const {items} = await readInbox(
    {
      searches: {
        'user:@me': searchPage(
          searchItem({number: 1, updated_at: '2026-11-18T10:00:00Z'}),
          searchItem({number: 2, updated_at: '2026-11-17T10:00:00Z'}),
        ),
      },
      requestedReviewersByPullRequestKey: {
        'test-user/widgets#1': [{login: 'first-reviewer'}, {combinedSlug: 'test-org/reviewers'}],
        'test-user/widgets#2': null,
      },
    },
    {reviewRunStore},
  )

  expect(items).toMatchObject([
    {
      number: 1,
      requestedReviewerLogins: ['first-reviewer'],
      requestedTeamCombinedSlugs: ['test-org/reviewers'],
      latestReview: {status: 'in-progress'},
    },
    {number: 2, requestedReviewerLogins: [], requestedTeamCombinedSlugs: []},
  ])
})

test('the requested reviewers are read one time for each pull request, with the token of the visitor', async () => {
  const fetchImpl = stubGitHubFetch({
    searches: {
      'review-requested:@me': searchPage(searchItem({number: 1}), searchItem({number: 2})),
      'assignee:@me': searchPage(searchItem({number: 2})),
      'user:@me': searchPage(
        searchItem({number: 3}),
        searchItem({number: 1, repository_url: 'https://api.github.com/repos/Test-User/Widgets'}),
      ),
    },
  })

  expect((await requestInbox(fetchImpl)).status).toBe(200)

  const graphQLCalls = callsTo(fetchImpl, '/graphql')
  expect(graphQLCalls.map(([, init]) => readAskedPullRequests(init))).toEqual([
    ['test-user/widgets#1', 'test-user/widgets#2', 'test-user/widgets#3'],
  ])
  expect(new Headers(graphQLCalls[0]?.[1]?.headers).get('authorization')).toBe('Bearer ghu_token')
})

test('the inbox answers with its items, empty lists and its reviews when the requested reviewers cannot be read', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const reviewRunStore = await createStoreWithRuns([
    {pullRequestKey: 'test-user/widgets#1', startedAt: minutesAgo(1)},
  ])

  const {items} = await readInbox(
    {
      searches: {'user:@me': searchPage(searchItem())},
      requestedReviewersByPullRequestKey: {'test-user/widgets#1': [{login: 'first-reviewer'}]},
      graphQLStatus: 502,
    },
    {reviewRunStore},
  )

  expect(items).toMatchObject([
    {
      number: 1,
      requestedReviewerLogins: [],
      requestedTeamCombinedSlugs: [],
      latestReview: {status: 'in-progress'},
    },
  ])
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('Requested reviewers read failed'), {
    error: 'Error: GitHub GraphQL answered 502',
  })
})

test('the inbox reads and gives the runs of the pull requests of the visitor only', async () => {
  const reviewRunStore = await createStoreWithRuns([
    {
      pullRequestKey: 'test-user/widgets#1',
      startedAt: new Date('2026-12-09T10:00:00Z'),
      result: {
        status: 'passed',
        reportedFindingCount: 0,
        finishedAt: new Date('2026-12-09T10:01:00Z'),
      },
    },
    // The same number in a repository that the visitor cannot see.
    {
      pullRequestKey: 'private-org/secrets#1',
      startedAt: new Date('2026-12-09T11:00:00Z'),
      result: {
        status: 'failed',
        reportedFindingCount: 7,
        highestReportedSeverity: 'critical',
        finishedAt: new Date('2026-12-09T11:07:00Z'),
      },
    },
    // A pull request of the same repository that no search gave.
    {
      pullRequestKey: 'test-user/widgets#2',
      startedAt: new Date('2026-12-09T12:00:00Z'),
      result: {
        status: 'failed',
        reportedFindingCount: 9,
        finishedAt: new Date('2026-12-09T12:09:00Z'),
      },
    },
  ])
  const listLatest = vi.spyOn(reviewRunStore, 'listLatest')

  const body = await readInbox(
    {searches: {'review-requested:@me': searchPage(searchItem())}},
    {reviewRunStore},
  )

  expect(listLatest.mock.calls).toEqual([[['test-user/widgets#1']]])
  expect(body.items.map((item) => item.latestReview)).toStrictEqual([
    {
      status: 'passed',
      reportedFindingCount: 0,
      startedAt: '2026-12-09T10:00:00.000Z',
      finishedAt: '2026-12-09T10:01:00.000Z',
    },
  ])
  const bodyText = JSON.stringify(body)
  for (const leakedText of ['secrets', 'critical', '2026-12-09T11', '2026-12-09T12']) {
    expect(bodyText).not.toContain(leakedText)
  }
})

test('the inbox reads the requested reviewers of the pull requests of the visitor only', async () => {
  // The same number in a repository that the visitor cannot see.
  const privatePullRequest = 'private-org/secrets#1'
  const fetchImpl = stubGitHubFetch({
    searches: {'review-requested:@me': searchPage(searchItem())},
    requestedReviewersByPullRequestKey: {
      'test-user/widgets#1': [{login: 'first-reviewer'}],
      [privatePullRequest]: [{login: 'secret-reviewer'}],
    },
  })

  const response = await requestInbox(fetchImpl, {
    url: `${INBOX_URL}?owner=private-org&repo=secrets&number=1&pullRequest=${encodeURIComponent(privatePullRequest)}`,
    headers: {'X-Pull-Request': privatePullRequest},
  })

  expect(response.status).toBe(200)
  expect(
    callsTo(fetchImpl, '/graphql').map(([, init]) => readAskedPullRequests(init)),
  ).toStrictEqual([['test-user/widgets#1']])
  const bodyText = await response.text()
  expect(bodyText).toContain('first-reviewer')
  for (const leakedText of ['secrets', 'secret-reviewer']) {
    expect(bodyText).not.toContain(leakedText)
  }
})

test('a different letter case in the owner and the repository does not lose the review', async () => {
  const reviewRunStore = await createStoreWithRuns([
    {pullRequestKey: 'test-user/widgets#1', startedAt: minutesAgo(1)},
  ])
  const {items} = await readInbox(
    {
      searches: {
        'review-requested:@me': searchPage(
          searchItem({repository_url: 'https://api.github.com/repos/Test-User/Widgets'}),
        ),
      },
    },
    {reviewRunStore},
  )

  expect(items[0]).toMatchObject({
    owner: 'Test-User',
    repo: 'Widgets',
    latestReview: {status: 'in-progress'},
  })
})

test.each<{name: string; stub: GitHubStub; isTruncated: boolean}>([
  {
    name: 'no search is cut',
    stub: {searches: {'review-requested:@me': searchPage(searchItem())}},
    isTruncated: false,
  },
  {
    name: 'GitHub has more review requests than the page gives',
    stub: {searches: {'review-requested:@me': {total_count: 21, items: [searchItem()]}}},
    isTruncated: true,
  },
  {
    name: 'GitHub has more assigned pull requests than the page gives',
    stub: {searches: {'assignee:@me': {total_count: 2, items: [searchItem()]}}},
    isTruncated: true,
  },
  {
    name: 'the list of watched repositories fills a full page',
    stub: {subscriptions: Array.from({length: 100}, (_, i) => ({full_name: `other/repo-${i}`}))},
    isTruncated: true,
  },
])('isTruncated is $isTruncated when $name', async ({stub, isTruncated}) => {
  expect((await readInbox(stub)).isTruncated).toBe(isTruncated)
})

// A full page of pull requests in a repository of its own for each search.
const fullSearchPage = (qualifiers: string) =>
  searchPage(
    ...Array.from({length: SEARCH_PAGE_SIZE}, (_, index) =>
      searchItem({
        number: index + 1,
        repository_url: `https://api.github.com/repos/test-user/${qualifiers.replaceAll(/[^a-z0-9-]/g, '-')}`,
      }),
    ),
  )

test('a load with every search at its limit does 8 searches and 1 GraphQL request, and is truncated', async () => {
  const orgLogins = Array.from({length: 40}, (_, i) => `organization-number-${i}`)
  const watchedOwners = Array.from({length: 40}, (_, i) => `owner-${i}`)
  const fetchImpl = stubGitHubFetch({
    orgs: orgLogins.map((login) => ({login})),
    subscriptions: watchedOwners.map((owner) => ({full_name: `${owner}/repository-name`})),
    installations: [...orgLogins, ...watchedOwners].map((login, id) => ({
      id,
      account: {login},
      repository_selection: 'all',
    })),
    answerOtherSearch: fullSearchPage,
  })

  const response = await requestInbox(fetchImpl)

  expect(searchCount(fetchImpl)).toBe(8)
  expect(callsTo(fetchImpl, '/graphql')).toHaveLength(1)
  const body: InboxListJson = await response.json()
  expect(body.items).toHaveLength(INBOX_REASONS.length * SEARCH_PAGE_SIZE)
  expect(body.isTruncated).toBe(true)
})

test.each<{name: string; searchStatus: number; status: number; reason?: string; wait?: string}>([
  {name: 'GitHub rejects the token', searchStatus: 401, status: 401, reason: 'sign-in-again'},
  {name: 'the search limit is spent', searchStatus: 429, status: 429, wait: '60'},
  {name: 'the search is unavailable', searchStatus: 500, status: 502},
])('answers $status when $name', async ({searchStatus, status, reason, wait}) => {
  const response = await requestInbox(stubGitHubFetch({searchStatus}))

  expect(response.status).toBe(status)
  expect(response.headers.get('Retry-After')).toBe(wait ?? null)
  const body: {reason?: string} = await response.json()
  expect(body.reason).toBe(reason)
})

test('answers 401 to a signed-out visitor before a request to GitHub', async () => {
  const fetchImpl = vi.fn<FetchLike>()
  vi.stubGlobal('fetch', fetchImpl)

  const response = await handleInboxListRequest(new Request(INBOX_URL))

  expect(response.status).toBe(401)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(response.headers.get('Vary')).toBe('Cookie')
  expect(fetchImpl).not.toHaveBeenCalled()
})

test.each<{stub: GitHubStub; status: number}>([
  {stub: {}, status: 200},
  {stub: {searchStatus: 500}, status: 502},
])('the $status answer is not cached and carries the refreshed session', async (row) => {
  const fetchImpl = stubGitHubFetch(row.stub)

  const response = await requestInbox(fetchImpl, {cookie: EXPIRED_SESSION_COOKIE})

  expect(response.status).toBe(row.status)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(response.headers.get('Vary')).toBe('Cookie')
  expect(response.headers.getSetCookie()).toEqual([expect.stringContaining('ghu_new')])
  const searches = fetchImpl.mock.calls.filter(([input]) => inputHref(input) !== TOKEN_URL)
  for (const [, init] of searches) {
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ghu_new')
  }
})
