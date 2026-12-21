// cSpell:ignore revisioncity -- the GitHub App's slug
import * as z from 'zod'
import {type CheckRunState, encodeCheckRun} from '../state/check-run-store'
import {bySeverity, type Finding, isAtLeast, type Severity} from './findings'
import {
  GitHubApiError,
  type GitHubRepository,
  type GitHubRequest,
  listAllPages,
  type PullRequestParams,
  repositoryPath,
} from './github-api'
import {
  fingerprintFinding,
  formatFindingComment,
  formatReviewBody,
  readFindingHead,
  readFingerprint,
} from './review-markdown'

export const CHECK_RUN_NAME = 'Revision City'

// One app serves every installation.
export const APP_SLUG = 'revisioncity'

// The login on the app's own comments in the REST API.
export const APP_BOT_LOGIN = `${APP_SLUG}[bot]`

// A review with more comments is hard to read. `postReview` does not post the
// rest, so the check run must list every finding.
const MAX_COMMENTS_PER_REVIEW = 50

// Reads at most 3000 review comments. On a pull request with more, a run can
// post a finding again.
const MAX_COMMENT_PAGES = 30

const ignoredResponseSchema = z.json()

const createdCheckRunSchema = z.object({id: z.number()})

// The check run of one review run on one head.
export interface RunCheckRunParams {
  request: GitHubRequest
  repository: GitHubRepository
  headSha: string
  runId: string
}

export async function createCheckRun({
  request,
  repository,
  headSha,
  runId,
}: RunCheckRunParams): Promise<number> {
  const checkRun = await request({
    method: 'POST',
    path: `${repositoryPath(repository)}/check-runs`,
    body: {
      name: CHECK_RUN_NAME,
      head_sha: headSha,
      ...encodeCheckRun({status: 'in-progress'}),
      // A passed or superseded check run keeps it, and `decodeCheckRun` ignores
      // an external id that it does not know.
      external_id: runId,
    },
    schema: createdCheckRunSchema,
  })
  return checkRun.id
}

// Each review run of the head adds one check run, so one page is enough.
const RUN_CHECK_RUNS_PAGE = 100

const runCheckRunSchema = z.object({
  id: z.number(),
  status: z.string(),
  external_id: z.string().nullable(),
})

const runCheckRunsSchema = z.object({check_runs: z.array(runCheckRunSchema)})

// GitHub can create a check run and lose the answer, so a retry must look for
// the run's check run before it creates one.
export async function findRunCheckRun({
  request,
  repository,
  headSha,
  runId,
}: RunCheckRunParams): Promise<number | undefined> {
  const {check_runs: checkRuns} = await request({
    path: `${repositoryPath(repository)}/commits/${headSha}/check-runs?check_name=${encodeURIComponent(CHECK_RUN_NAME)}&filter=all&per_page=${RUN_CHECK_RUNS_PAGE}`,
    schema: runCheckRunsSchema,
  })
  return checkRuns.find(
    (checkRun) => checkRun.external_id === runId && checkRun.status !== 'completed',
  )?.id
}

export {DISMISS_ACTION} from '../state/check-run-store'

export interface UpdateCheckRunParams {
  request: GitHubRequest
  repository: GitHubRepository
  checkRunId: number
  state: CheckRunState
}

export async function updateCheckRun({
  request,
  repository,
  checkRunId,
  state,
}: UpdateCheckRunParams): Promise<void> {
  await request({
    method: 'PATCH',
    path: `${repositoryPath(repository)}/check-runs/${checkRunId}`,
    body: encodeCheckRun(state),
    schema: ignoredResponseSchema,
  })
}

export interface RemoveLabelParams extends PullRequestParams {
  label: string
}

export async function removeLabel({
  request,
  repository,
  pullNumber,
  label,
}: RemoveLabelParams): Promise<void> {
  await request({
    method: 'DELETE',
    path: `${repositoryPath(repository)}/issues/${pullNumber}/labels/${encodeURIComponent(label)}`,
    schema: ignoredResponseSchema,
  })
}

const reviewCommentSchema = z.object({
  body: z.string(),
  path: z.string(),
  // Null when a push changes the lines and the comment becomes outdated.
  line: z.number().nullable(),
  user: z.object({login: z.string()}).nullable(),
})

const reviewCommentPageSchema = z.array(reviewCommentSchema)

export interface PostReviewParams extends PullRequestParams {
  headSha: string
  findings: readonly Finding[]
}

export interface PostedReview {
  count: number
  // False when GitHub refused the inline comments, so the findings have no
  // threads.
  inline: boolean
  // One for each finding, in the same order.
  fingerprints: string[]
}

// A finding at the place of an earlier comment of the app, and not more severe
// than that comment, takes over the fingerprint of that comment and is not
// posted again. The other findings get a new fingerprint, and the review posts
// at most `MAX_COMMENTS_PER_REVIEW` of them, most severe first.
export async function postReview({
  request,
  repository,
  pullNumber,
  headSha,
  findings,
}: PostReviewParams): Promise<PostedReview> {
  const pullPath = `${repositoryPath(repository)}/pulls/${pullNumber}`
  const comments = await listAllPages({
    request,
    path: `${pullPath}/comments`,
    pageSchema: reviewCommentPageSchema,
    maxPages: MAX_COMMENT_PAGES,
  })
  const claimed = claimComments({findings, comments: comments.flatMap(readAppComment)})
  const named = await Promise.all(
    findings.map(async (finding, index) => ({
      finding,
      fingerprint: claimed[index] ?? (await fingerprintFinding(finding)),
      isNew: claimed[index] === undefined,
    })),
  )
  const fingerprints = named.map(({fingerprint}) => fingerprint)
  const fresh = named
    .filter(({isNew}) => isNew)
    .toSorted((a, b) => bySeverity(a.finding, b.finding))
    .slice(0, MAX_COMMENTS_PER_REVIEW)
  if (fresh.length === 0) {
    return {count: 0, inline: true, fingerprints}
  }
  const freshFindings = fresh.map(({finding}) => finding)
  const review = {commit_id: headSha, event: 'COMMENT'}
  try {
    await request({
      method: 'POST',
      path: `${pullPath}/reviews`,
      body: {
        ...review,
        body: formatReviewBody({findings: freshFindings, inlineAccepted: true}),
        comments: fresh.map(({finding, fingerprint}) => ({
          path: finding.path,
          body: formatFindingComment({finding, fingerprint, repository, headSha}),
          side: 'RIGHT',
          line: finding.endLine,
          ...(finding.startLine < finding.endLine
            ? {start_line: finding.startLine, start_side: 'RIGHT'}
            : {}),
        })),
      },
      schema: ignoredResponseSchema,
    })
  } catch (error) {
    // GitHub refuses the whole review when it cannot place one comment. The
    // body then lists the findings. A later run reads only inline comments, so
    // it posts them again.
    if (!(error instanceof GitHubApiError && error.status === 422)) {
      throw error
    }
    await request({
      method: 'POST',
      path: `${pullPath}/reviews`,
      body: {...review, body: formatReviewBody({findings: freshFindings, inlineAccepted: false})},
      schema: ignoredResponseSchema,
    })
    return {count: fresh.length, inline: false, fingerprints}
  }
  return {count: fresh.length, inline: true, fingerprints}
}

// A comment of the app that is not outdated. Its place is its reviewer, its
// path, and its line, which GitHub moves when a push moves the code.
interface AppComment {
  fingerprint: string
  severity: Severity
  reviewerId: string
  path: string
  line: number
}

function readAppComment({
  body,
  path,
  line,
  user,
}: z.infer<typeof reviewCommentSchema>): AppComment[] {
  const fingerprint = readFingerprint(body)
  const head = readFindingHead(body)
  return user?.login === APP_BOT_LOGIN &&
    fingerprint !== undefined &&
    head !== undefined &&
    line !== null
    ? [{fingerprint, ...head, path, line}]
    : []
}

interface ClaimCommentsParams {
  findings: readonly Finding[]
  comments: readonly AppComment[]
}

// Gives each finding the fingerprint of the first comment at its place, or
// undefined. A finding ends where GitHub shows its comment. A finding that is
// more severe than the comment is a new problem, so that a resolved thread does
// not hide it. Each comment goes to one finding at most, the first one in the
// list.
function claimComments({findings, comments}: ClaimCommentsParams): (string | undefined)[] {
  return findings.reduce<{claimed: (string | undefined)[]; free: readonly AppComment[]}>(
    ({claimed, free}, finding) => {
      const match = free.find(
        (comment) =>
          comment.reviewerId === finding.reviewerId &&
          comment.path === finding.path &&
          comment.line === finding.endLine &&
          isAtLeast({severity: comment.severity, threshold: finding.severity}),
      )
      return {
        claimed: [...claimed, match?.fingerprint],
        free: free.filter((comment) => comment !== match),
      }
    },
    {claimed: [], free: comments},
  ).claimed
}
