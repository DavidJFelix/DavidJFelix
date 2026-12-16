import type {GitHubAuthOptions} from '@/diffs/lib/github-auth'
import {
  type PullRequestSearchItem,
  type PullRequestSearchResult,
  searchPullRequests,
} from '@/diffs/lib/github-pull-request-search'
import {
  createPullRequestKey,
  handlePullRequestSearchRequest,
  searchPullRequestGroups,
  type VisitorSearchParams,
} from '@/diffs/lib/github-pull-requests'
import {isNullish} from '@/diffs/lib/nullish'
import {readOptionalDate} from '@/lib/json-read'
import type {ReviewRun, ReviewRunStatus, ReviewRunStore} from '@/reviews/lib/review-run-store'

import {
  INBOX_REASONS,
  INBOX_REVIEW_STATUSES,
  type InboxItem,
  type InboxReason,
  type InboxReview,
  type InboxReviewStatus,
} from './inbox-item'
import {
  type ListRequestedReviewersParams,
  listRequestedReviewers,
  type RequestedReviewers,
} from './requested-reviewers'

export interface InboxListBody {
  items: InboxItem[]
  // True when the list can miss pull requests: a list of organizations or repositories was cut
  // before its search, or GitHub has more pull requests than a search gave.
  isTruncated: boolean
}

type InboxSearches = Readonly<Record<InboxReason, PullRequestSearchResult>>

export interface InboxListOptions extends GitHubAuthOptions {
  reviewRunStore?: ReviewRunStore
}

// Lists the open pull requests of the signed-in visitor, each one time with all its reasons and its
// requested reviewers, the newest update first. A visitor with nothing to search gets an empty
// list, not an error. With a review run store, each pull request that Revision City reviewed also
// has its latest review.
export function handleInboxListRequest(
  request: Request,
  {reviewRunStore, ...options}: InboxListOptions = {},
): Promise<Response> {
  return handlePullRequestSearchRequest({
    list: (params) => listInbox({...params, reviewRunStore}),
    options,
    request,
  })
}

interface ListInboxParams extends VisitorSearchParams {
  reviewRunStore: ReviewRunStore | undefined
}

// GitHub lets one user do 30 searches a minute. One inbox load does at most 8: at most 7 in
// `searchPullRequestGroups`, and 1 for the review requests. The read of the requested reviewers
// adds at most 1 GraphQL request, which GitHub counts against a different limit than search.
async function listInbox({reviewRunStore, ...params}: ListInboxParams): Promise<InboxListBody> {
  const [groups, reviewRequested] = await Promise.all([
    searchPullRequestGroups(params),
    // GitHub also finds a request to a team of the visitor, and drops a request after the visitor
    // reviews: https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests
    searchPullRequests({
      fetcher: params.fetcher,
      qualifiers: ['review-requested:@me'],
      token: params.token,
    }),
  ])
  const searches: InboxSearches = {'review-requested': reviewRequested, ...groups}
  const pullRequests = mergeSearchesByPullRequestKey(searches)
  // The keys and the pull requests come only from what GitHub gave for the token of the visitor. So
  // the review and the requested reviewers of a private pull request go only to a visitor who can
  // see that pull request.
  const [latestReviews, requestedReviewers] = await Promise.all([
    readLatestReviews({pullRequestKeys: [...pullRequests.keys()], reviewRunStore}),
    readRequestedReviewers({
      fetcher: params.fetcher,
      token: params.token,
      pullRequests: [...pullRequests.values()].map(({pullRequest}) => pullRequest),
    }),
  ])
  const items = [...pullRequests].map(([key, {pullRequest, reasons}]) =>
    createInboxItem({
      pullRequest,
      reasons,
      latestReview: latestReviews.get(key),
      requestedReviewers: requestedReviewers.get(key),
    }),
  )
  return {
    items: items.toSorted((a, b) => readSortTime(b) - readSortTime(a)),
    isTruncated: Object.values(searches).some((search) => isSearchCut(search)),
  }
}

interface PullRequestWithReasons {
  pullRequest: PullRequestSearchItem
  reasons: InboxReason[]
}

function mergeSearchesByPullRequestKey(
  searches: InboxSearches,
): ReadonlyMap<string, PullRequestWithReasons> {
  const pullRequests = new Map<string, PullRequestWithReasons>()
  for (const reason of INBOX_REASONS) {
    for (const pullRequest of searches[reason].items) {
      const key = createPullRequestKey(pullRequest)
      const earlier = pullRequests.get(key)
      pullRequests.set(
        key,
        isNullish(earlier)
          ? {pullRequest, reasons: [reason]}
          : {...earlier, reasons: [...earlier.reasons, reason]},
      )
    }
  }
  return pullRequests
}

interface CreateInboxItemParams extends PullRequestWithReasons {
  latestReview: InboxReview | undefined
  requestedReviewers: RequestedReviewers | undefined
}

function createInboxItem({
  pullRequest,
  reasons,
  latestReview,
  requestedReviewers,
}: CreateInboxItemParams): InboxItem {
  return {
    owner: pullRequest.owner,
    repo: pullRequest.repo,
    number: pullRequest.number,
    title: pullRequest.title,
    authorLogin: pullRequest.author,
    updatedAt: readOptionalDate(pullRequest.updatedAt),
    draft: pullRequest.draft,
    assigneeLogins: pullRequest.assigneeLogins,
    requestedReviewerLogins: requestedReviewers?.logins ?? [],
    requestedTeamCombinedSlugs: requestedReviewers?.teamCombinedSlugs ?? [],
    reasons,
    latestReview,
  }
}

// A pull request with no time sorts as the start of the epoch, so it comes after the others.
function readSortTime(item: InboxItem): number {
  return item.updatedAt?.getTime() ?? 0
}

function isSearchCut(search: PullRequestSearchResult): boolean {
  return search.truncated === true || search.totalCount > search.items.length
}

// A run that is in progress for longer than this stopped without an end, so "running" is false.
const RUNNING_REVIEW_TIME_LIMIT_MS = 60 * 60 * 1000

const REVIEW_READ_FAILURE_LOG_MESSAGE = 'Review run store failed; the inbox answers without reviews'

interface ReadLatestReviewsParams {
  pullRequestKeys: readonly string[]
  reviewRunStore: ReviewRunStore | undefined
}

// The reviews are an addition to the list. A failed read gives no reviews, not a failed inbox.
async function readLatestReviews({
  pullRequestKeys,
  reviewRunStore,
}: ReadLatestReviewsParams): Promise<ReadonlyMap<string, InboxReview>> {
  if (isNullish(reviewRunStore)) {
    return new Map()
  }
  try {
    const runs = await reviewRunStore.listLatest(pullRequestKeys)
    const readAt = Date.now()
    return new Map(
      [...runs].flatMap(([key, run]) => {
        const review = createInboxReview({run, readAt})
        return isNullish(review) ? [] : [[key, review] as const]
      }),
    )
  } catch (error) {
    console.warn(REVIEW_READ_FAILURE_LOG_MESSAGE, {error: String(error)})
    return new Map()
  }
}

interface CreateInboxReviewParams {
  run: ReviewRun
  readAt: number
}

function createInboxReview({run, readAt}: CreateInboxReviewParams): InboxReview | undefined {
  const {status, reportedFindingCount, highestReportedSeverity, startedAt, finishedAt} = run
  if (!isInboxReviewStatus(status)) {
    return undefined
  }
  if (status === 'in-progress' && readAt - startedAt.getTime() > RUNNING_REVIEW_TIME_LIMIT_MS) {
    return undefined
  }
  return {
    status,
    reportedFindingCount,
    ...(isNullish(highestReportedSeverity) ? {} : {highestReportedSeverity}),
    startedAt,
    ...(isNullish(finishedAt) ? {} : {finishedAt}),
  }
}

function isInboxReviewStatus(status: ReviewRunStatus): status is InboxReviewStatus {
  return INBOX_REVIEW_STATUSES.some((inboxStatus) => inboxStatus === status)
}

const REQUESTED_REVIEWERS_READ_FAILURE_LOG_MESSAGE =
  'Requested reviewers read failed; the inbox answers without requested reviewers'

// The requested reviewers are an addition to the list. A failed read gives empty lists, not a
// failed inbox.
async function readRequestedReviewers(
  params: ListRequestedReviewersParams,
): Promise<ReadonlyMap<string, RequestedReviewers>> {
  try {
    return await listRequestedReviewers(params)
  } catch (error) {
    console.warn(REQUESTED_REVIEWERS_READ_FAILURE_LOG_MESSAGE, {error: String(error)})
    return new Map()
  }
}
