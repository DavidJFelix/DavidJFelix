import {expect, test, vi} from 'vitest'
import {createPullRequestKey} from '@/diffs/lib/github-pull-requests'
import type {GitHubFetch} from '@/lib/github-http'

import {listRequestedReviewers} from './requested-reviewers'

const TOKEN = 'ghu_visitor'
const OWNER = 'example-org'
const REPO = 'widgets'

interface GraphQLRequest {
  query: string
  variables: Record<string, unknown>
}

const readGraphQLRequest = (init: Parameters<GitHubFetch>[1]): GraphQLRequest => {
  if (typeof init?.body !== 'string') {
    throw new Error('The request has no JSON body')
  }
  return JSON.parse(init.body)
}

const widgetsPullRequest = (number: number) => ({owner: OWNER, repo: REPO, number})

const widgetsKey = (number: number): string => createPullRequestKey(widgetsPullRequest(number))

// GitHub's answer for one alias. Each requested reviewer is `{login}`, `{combinedSlug}` or `null`.
const repositoryAnswer = (...requestedReviewers: unknown[]) => ({
  pullRequest: {
    reviewRequests: {nodes: requestedReviewers.map((requestedReviewer) => ({requestedReviewer}))},
  },
})

const answerWith = (body: unknown) => vi.fn<GitHubFetch>(async () => Response.json(body))

const silenceWarnings = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined)

test('no pull requests need no request', async () => {
  const fetcher = vi.fn<GitHubFetch>()

  const reviewers = await listRequestedReviewers({fetcher, token: TOKEN, pullRequests: []})

  expect(reviewers).toEqual(new Map())
  expect(fetcher).not.toHaveBeenCalled()
})

test('one POST to the GraphQL endpoint carries the token of the visitor', async () => {
  const fetcher = answerWith({data: {pullRequest0: repositoryAnswer()}})

  await listRequestedReviewers({fetcher, token: TOKEN, pullRequests: [widgetsPullRequest(1)]})

  expect(fetcher).toHaveBeenCalledOnce()
  const [input, init] = fetcher.mock.calls[0] ?? []
  expect(input).toBe('https://api.github.com/graphql')
  expect(init).toMatchObject({
    method: 'POST',
    headers: {Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json'},
  })
  expect(readGraphQLRequest(init).variables).toEqual({owner0: OWNER, name0: REPO, number0: 1})
})

test('users, bots and mannequins give logins, and teams and enterprise teams give combined slugs', async () => {
  const fetcher = answerWith({
    data: {
      pullRequest0: repositoryAnswer(
        {login: 'first-reviewer'},
        {login: 'review-bot'},
        {login: 'imported-reviewer'},
        {combinedSlug: 'example-org/reviewers'},
        {combinedSlug: 'example-business/release-managers'},
      ),
    },
  })

  const reviewers = await listRequestedReviewers({
    fetcher,
    token: TOKEN,
    pullRequests: [widgetsPullRequest(1)],
  })

  expect(reviewers).toEqual(
    new Map([
      [
        widgetsKey(1),
        {
          logins: ['first-reviewer', 'review-bot', 'imported-reviewer'],
          teamCombinedSlugs: ['example-org/reviewers', 'example-business/release-managers'],
        },
      ],
    ]),
  )
})

test('a requested reviewer that is null is left out, and the pull request keeps its other reviewers', async () => {
  const fetcher = answerWith({
    data: {pullRequest0: repositoryAnswer(null, {login: 'first-reviewer'}, null)},
  })

  const reviewers = await listRequestedReviewers({
    fetcher,
    token: TOKEN,
    pullRequests: [widgetsPullRequest(1)],
  })

  expect(reviewers.get(widgetsKey(1))).toEqual({logins: ['first-reviewer'], teamCombinedSlugs: []})
})

test('a pull request with no pending request has an entry with two empty lists', async () => {
  const fetcher = answerWith({data: {pullRequest0: repositoryAnswer()}})

  const reviewers = await listRequestedReviewers({
    fetcher,
    token: TOKEN,
    pullRequests: [widgetsPullRequest(1)],
  })

  expect(reviewers.get(widgetsKey(1))).toEqual({logins: [], teamCombinedSlugs: []})
})

test('a login or a combined slug appears one time in its list', async () => {
  const fetcher = answerWith({
    data: {
      pullRequest0: repositoryAnswer(
        {login: 'first-reviewer'},
        {combinedSlug: 'example-org/reviewers'},
        {login: 'first-reviewer'},
        {combinedSlug: 'example-org/reviewers'},
      ),
    },
  })

  const reviewers = await listRequestedReviewers({
    fetcher,
    token: TOKEN,
    pullRequests: [widgetsPullRequest(1)],
  })

  expect(reviewers.get(widgetsKey(1))).toEqual({
    logins: ['first-reviewer'],
    teamCombinedSlugs: ['example-org/reviewers'],
  })
})

test('a partial answer gives the answered pull requests and logs only how many got no answer', async () => {
  const warn = silenceWarnings()
  const hiddenRepo = `hidden-${REPO}`
  const fetcher = answerWith({
    data: {
      pullRequest0: null,
      pullRequest1: {pullRequest: null},
      pullRequest2: repositoryAnswer({login: 'first-reviewer'}),
    },
    errors: [
      {
        type: 'NOT_FOUND',
        path: ['pullRequest0'],
        locations: [{line: 2, column: 1}],
        message: `Could not resolve to a Repository with the name '${OWNER}/${hiddenRepo}'.`,
      },
      {
        type: 'NOT_FOUND',
        path: ['pullRequest1', 'pullRequest'],
        locations: [{line: 3, column: 78}],
        message: 'Could not resolve to a PullRequest with the number of 2.',
      },
    ],
  })

  const reviewers = await listRequestedReviewers({
    fetcher,
    token: TOKEN,
    pullRequests: [{owner: OWNER, repo: hiddenRepo, number: 1}, ...[2, 3].map(widgetsPullRequest)],
  })

  expect([...reviewers.keys()]).toEqual([widgetsKey(3)])
  expect(warn).toHaveBeenCalledOnce()
  expect(warn).toHaveBeenCalledWith(expect.any(String), {unansweredPullRequestCount: 2})
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(new RegExp(`${hiddenRepo}|${TOKEN}|query`))
})

const NO_DATA_MESSAGE = 'GitHub GraphQL answered with no data'

test.each<{answer: string; fetcher: GitHubFetch; message: string | RegExp}>([
  {
    answer: 'a status that is not ok',
    fetcher: async () => Response.json({message: 'Bad credentials'}, {status: 401}),
    message: 'GitHub GraphQL answered 401',
  },
  {
    answer: 'errors and no data',
    fetcher: async () =>
      Response.json({errors: [{type: 'RATE_LIMITED', message: 'API rate limit exceeded'}]}),
    message: NO_DATA_MESSAGE,
  },
  {
    answer: 'data that is null',
    fetcher: async () => Response.json({data: null, errors: [{message: 'Something went wrong'}]}),
    message: NO_DATA_MESSAGE,
  },
  {
    answer: 'a body that is not an object',
    fetcher: async () => Response.json(null),
    message: NO_DATA_MESSAGE,
  },
  {
    answer: 'a body that is not JSON',
    fetcher: async () => new Response('<html></html>'),
    message: /JSON/,
  },
  {
    answer: 'a network error',
    fetcher: async () => {
      throw new TypeError('fetch failed')
    },
    message: 'fetch failed',
  },
])('a request that fails as a whole with $answer rejects', async ({fetcher, message}) => {
  await expect(
    listRequestedReviewers({fetcher, token: TOKEN, pullRequests: [widgetsPullRequest(1)]}),
  ).rejects.toThrow(message)
})

test('more than 100 pull requests go out in two requests at the same time and come back as one map', async () => {
  const pullRequests = Array.from({length: 101}, (_, index) => widgetsPullRequest(index + 1))
  const fetcher = vi.fn<GitHubFetch>(async (_input, init) => {
    const {variables} = readGraphQLRequest(init)
    const pullRequestCount = Object.keys(variables).length / 3
    const data = Object.fromEntries(
      Array.from({length: pullRequestCount}, (_, index) => [
        `pullRequest${index}`,
        repositoryAnswer({login: `reviewer-${String(variables[`number${index}`])}`}),
      ]),
    )
    return Response.json({data})
  })

  const pending = listRequestedReviewers({fetcher, token: TOKEN, pullRequests})
  expect(fetcher).toHaveBeenCalledTimes(2)
  const reviewers = await pending

  const requestSizes = fetcher.mock.calls.map(
    ([, init]) => Object.keys(readGraphQLRequest(init).variables).length / 3,
  )
  expect(requestSizes).toEqual([100, 1])
  expect(reviewers.size).toBe(101)
  expect(reviewers.get(widgetsKey(1))).toEqual({logins: ['reviewer-1'], teamCombinedSlugs: []})
  expect(reviewers.get(widgetsKey(101))).toEqual({logins: ['reviewer-101'], teamCombinedSlugs: []})
})

test('owners, names and numbers reach only the variables, never the query text', async () => {
  silenceWarnings()
  const fetcher = answerWith({data: {}})
  const owner = 'a") { x }'

  await listRequestedReviewers({
    fetcher,
    token: TOKEN,
    pullRequests: [{owner, repo: REPO, number: 7}],
  })
  await listRequestedReviewers({fetcher, token: TOKEN, pullRequests: [widgetsPullRequest(8)]})

  const [first, second] = fetcher.mock.calls.map(([, init]) => readGraphQLRequest(init))
  expect(first?.query).toBe(second?.query)
  expect(first?.query).not.toContain(owner)
  expect(first?.variables).toEqual({owner0: owner, name0: REPO, number0: 7})
})

test('the keys are pull request keys, so the letter case of owner and repository loses no entry', async () => {
  const fetcher = answerWith({data: {pullRequest0: repositoryAnswer({login: 'first-reviewer'})}})

  const reviewers = await listRequestedReviewers({
    fetcher,
    token: TOKEN,
    pullRequests: [{owner: 'Example-Org', repo: 'Widgets', number: 1}],
  })

  expect(reviewers.get(widgetsKey(1))).toEqual({logins: ['first-reviewer'], teamCombinedSlugs: []})
})
