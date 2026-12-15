import type {PullRequestSearchItem} from '@/diffs/lib/github-pull-request-search'
import {createPullRequestKey} from '@/diffs/lib/github-pull-requests'
import {isNullish} from '@/diffs/lib/nullish'
import {createGitHubApiUrl, createGitHubHeaders, type GitHubFetch} from '@/lib/github-http'
import {isRecord, readOptionalString, readUnknownPath} from '@/lib/json-read'

// The people and teams that GitHub asked for a review and that did not review yet.
export interface RequestedReviewers {
  logins: string[]
  teamCombinedSlugs: string[]
}

type PullRequestReference = Pick<PullRequestSearchItem, 'owner' | 'repo' | 'number'>

export interface ListRequestedReviewersParams {
  fetcher: GitHubFetch
  token: string
  pullRequests: readonly PullRequestReference[]
}

const PULL_REQUESTS_PER_REQUEST = 100
const REVIEW_REQUESTS_PER_PULL_REQUEST = 20

const UNANSWERED_LOG_MESSAGE = 'GitHub gave no requested reviewers for some pull requests'

// GitHub's reference lists the members of the `requestedReviewer` union:
// https://docs.github.com/en/graphql/reference/pulls#union-requestedreviewer
const REQUESTED_REVIEWERS_FRAGMENT = `fragment RequestedReviewers on PullRequest {
  reviewRequests(first: ${REVIEW_REQUESTS_PER_PULL_REQUEST}) {
    nodes {
      requestedReviewer {
        ... on User { login }
        ... on Bot { login }
        ... on Mannequin { login }
        ... on Team { combinedSlug }
        ... on EnterpriseTeam { combinedSlug }
      }
    }
  }
}`

// The first 20 pending review requests of each pull request, by its `createPullRequestKey`. A pull
// request that GitHub gave no answer for has no entry. If a request fails as a whole, the promise
// rejects.
export async function listRequestedReviewers({
  fetcher,
  token,
  pullRequests,
}: ListRequestedReviewersParams): Promise<Map<string, RequestedReviewers>> {
  const groups = Array.from(
    {length: Math.ceil(pullRequests.length / PULL_REQUESTS_PER_REQUEST)},
    (_, index) =>
      pullRequests.slice(
        index * PULL_REQUESTS_PER_REQUEST,
        (index + 1) * PULL_REQUESTS_PER_REQUEST,
      ),
  )
  const answers = await Promise.all(
    groups.map((group) => readRequestedReviewers({fetcher, token, pullRequests: group})),
  )
  const entries = answers.flat()
  const unansweredPullRequestCount = pullRequests.length - entries.length
  if (unansweredPullRequestCount > 0) {
    console.warn(UNANSWERED_LOG_MESSAGE, {unansweredPullRequestCount})
  }
  return new Map(entries)
}

async function readRequestedReviewers({
  fetcher,
  token,
  pullRequests,
}: ListRequestedReviewersParams): Promise<Array<readonly [string, RequestedReviewers]>> {
  const response = await fetcher(createGitHubApiUrl({path: '/graphql'}), {
    method: 'POST',
    headers: {
      ...createGitHubHeaders({media: 'json', authorization: {kind: 'token', token}}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: createQuery(pullRequests.length),
      variables: createVariables(pullRequests),
    }),
  })
  if (!response.ok) {
    throw new Error(`GitHub GraphQL answered ${response.status}`)
  }
  // If only some aliases fail, GitHub answers 200 with `data` and an `errors` list.
  const body: unknown = await response.json()
  const data = isRecord(body) ? body.data : undefined
  if (!isRecord(data)) {
    throw new Error('GitHub GraphQL answered with no data')
  }
  return pullRequests.flatMap((pullRequest, index) => {
    const requestedReviewers = readRequestedReviewersAnswer(data[createAlias(index)])
    return isNullish(requestedReviewers)
      ? []
      : [[createPullRequestKey(pullRequest), requestedReviewers] as const]
  })
}

function createAlias(index: number): string {
  return `pullRequest${index}`
}

// Owners, names and numbers go only into the variables, so that no value can change the query.
function createQuery(pullRequestCount: number): string {
  const indexes = Array.from({length: pullRequestCount}, (_, index) => index)
  const variables = indexes.map(
    (index) => `$owner${index}: String!, $name${index}: String!, $number${index}: Int!`,
  )
  const fields = indexes.map(
    (index) =>
      `${createAlias(index)}: repository(owner: $owner${index}, name: $name${index}) { pullRequest(number: $number${index}) { ...RequestedReviewers } }`,
  )
  return `query (${variables.join(', ')}) {\n${fields.join('\n')}\n}\n${REQUESTED_REVIEWERS_FRAGMENT}`
}

function createVariables(
  pullRequests: readonly PullRequestReference[],
): Record<string, string | number> {
  return Object.fromEntries(
    pullRequests.flatMap(({owner, repo, number}, index) => [
      [`owner${index}`, owner],
      [`name${index}`, repo],
      [`number${index}`, number],
    ]),
  )
}

// GitHub gives `null` for a repository or a pull request that the token cannot read. If the token
// cannot read a team, its requested reviewer is `null`.
function readRequestedReviewersAnswer(repository: unknown): RequestedReviewers | undefined {
  const nodes = readUnknownPath(repository, ['pullRequest', 'reviewRequests', 'nodes'])
  if (!Array.isArray(nodes)) {
    return undefined
  }
  const reviewers = nodes.map((node: unknown) => readUnknownPath(node, ['requestedReviewer']))
  return {
    logins: readUniqueStrings({reviewers, field: 'login'}),
    teamCombinedSlugs: readUniqueStrings({reviewers, field: 'combinedSlug'}),
  }
}

interface ReadUniqueStringsParams {
  reviewers: unknown[]
  field: 'login' | 'combinedSlug'
}

function readUniqueStrings({reviewers, field}: ReadUniqueStringsParams): string[] {
  return [
    ...new Set(
      reviewers.flatMap((reviewer) => readOptionalString(readUnknownPath(reviewer, [field])) ?? []),
    ),
  ]
}
