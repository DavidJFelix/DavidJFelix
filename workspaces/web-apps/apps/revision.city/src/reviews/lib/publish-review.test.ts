// cSpell:ignore revisioncity -- the GitHub App's slug
import {expect, test} from 'vitest'
import * as z from 'zod'
import type {Finding} from './findings'
import {GitHubApiError, type GitHubRequest} from './github-api'
import {
  createCheckRun,
  findRunCheckRun,
  postReview,
  removeLabel,
  updateCheckRun,
} from './publish-review'
import {fingerprintFinding, formatFindingComment} from './review-markdown'

const repository = {owner: 'acme', name: 'repo'}

interface RecordedRequest {
  method: string
  path: string
  body?: unknown
}

function fakeGitHub(respond: (call: RecordedRequest) => unknown = () => ({})) {
  const calls: RecordedRequest[] = []
  const request: GitHubRequest = async ({method = 'GET', path, body, schema}) => {
    const call = {method, path, ...(body === undefined ? {} : {body})}
    calls.push(call)
    return schema.parse(await respond(call))
  }
  return {request, calls}
}

const finding = (changes: Partial<Finding> = {}): Finding => ({
  reviewerId: 'security',
  path: 'src/a.ts',
  severity: 'high',
  title: 'Token leaks',
  body: 'The token reaches the log.',
  checked: true,
  startLine: 4,
  endLine: 4,
  ...changes,
})

const runId = 'review-run'

test('createCheckRun starts an in-progress check run of the review run on the head', async () => {
  const github = fakeGitHub(() => ({id: 31}))

  expect(await createCheckRun({request: github.request, repository, headSha: 'abc', runId})).toBe(
    31,
  )
  expect(github.calls).toEqual([
    {
      method: 'POST',
      path: '/repos/acme/repo/check-runs',
      body: {name: 'Revision City', head_sha: 'abc', status: 'in_progress', external_id: runId},
    },
  ])
})

const listedCheckRun = (id: number, status: string, externalId: string | null) => ({
  id,
  status,
  external_id: externalId,
})

test.each([
  {
    case: 'an in-progress check run of the review run',
    listed: [listedCheckRun(30, 'in_progress', 'other-run'), listedCheckRun(31, 'queued', runId)],
    expected: 31,
  },
  {
    case: 'no in-progress check run of the review run',
    listed: [
      listedCheckRun(30, 'in_progress', null),
      listedCheckRun(31, 'completed', runId),
      listedCheckRun(32, 'in_progress', 'failed'),
    ],
    expected: undefined,
  },
])('findRunCheckRun finds $case', async ({listed, expected}) => {
  const github = fakeGitHub(() => ({total_count: listed.length, check_runs: listed}))

  expect(await findRunCheckRun({request: github.request, repository, headSha: 'abc', runId})).toBe(
    expected,
  )
  expect(github.calls).toEqual([
    {
      method: 'GET',
      path: '/repos/acme/repo/commits/abc/check-runs?check_name=Revision%20City&filter=all&per_page=100',
    },
  ])
})

test('updateCheckRun sets the conclusion and the output', async () => {
  const github = fakeGitHub()

  await updateCheckRun({
    request: github.request,
    repository,
    checkRunId: 31,
    state: {status: 'passed', reviewOutput: {title: 'No findings', summary: 'Clean'}},
  })

  expect(github.calls).toEqual([
    {
      method: 'PATCH',
      path: '/repos/acme/repo/check-runs/31',
      body: {
        status: 'completed',
        conclusion: 'success',
        output: {title: 'No findings', summary: 'Clean'},
        actions: [],
      },
    },
  ])
})

test('updateCheckRun adds the dismiss button to a failed check run', async () => {
  const github = fakeGitHub()

  await updateCheckRun({
    request: github.request,
    repository,
    checkRunId: 31,
    state: {status: 'failed-resolvable', reviewOutput: {title: '1 finding', summary: 'Cost'}},
  })

  expect(github.calls[0].body).toMatchObject({
    actions: [{label: 'Dismiss findings', identifier: 'dismiss'}],
    external_id: 'resolvable-findings',
  })
})

test('removeLabel removes the label from the pull request', async () => {
  const github = fakeGitHub(() => [])

  await removeLabel({request: github.request, repository, pullNumber: 7, label: 'Revision City'})

  expect(github.calls).toEqual([
    {method: 'DELETE', path: '/repos/acme/repo/issues/7/labels/Revision%20City'},
  ])
})

const COMMENTS_PATH = '/repos/acme/repo/pulls/7/comments?per_page=100&page=1'
const REVIEWS_PATH = '/repos/acme/repo/pulls/7/reviews'

test('postReview posts each new finding as an inline comment on the head', async () => {
  const github = fakeGitHub(({path}) => (path === COMMENTS_PATH ? [] : {id: 1}))
  const single = finding()
  const range = finding({reviewerId: 'correctness', startLine: 8, endLine: 10, title: 'Off by one'})

  const posted = await postReview({
    request: github.request,
    repository,
    pullNumber: 7,
    headSha: 'abc',
    findings: [single, range],
  })

  expect(posted).toEqual({
    count: 2,
    inline: true,
    fingerprints: [await fingerprintFinding(single), await fingerprintFinding(range)],
  })
  const [, review] = github.calls
  expect(review).toMatchObject({
    method: 'POST',
    path: REVIEWS_PATH,
    body: {
      commit_id: 'abc',
      event: 'COMMENT',
      body: 'Revision City posted 2 new findings. The Revision City check lists every finding.',
      comments: [
        {path: 'src/a.ts', side: 'RIGHT', line: 4},
        {path: 'src/a.ts', side: 'RIGHT', line: 10, start_line: 8, start_side: 'RIGHT'},
      ],
    },
  })
  const [comment] = sentComments(review.body)
  expect(
    comment.body.startsWith(`<!-- revision-city:${await fingerprintFinding(single)} -->`),
  ).toBe(true)
})

const sentCommentsSchema = z.object({comments: z.array(z.object({body: z.string()}))})

const sentComments = (body: unknown) => sentCommentsSchema.parse(body).comments

const OLD_FINGERPRINT = '0123456789abcdef'

// A comment of the app as GitHub lists it. The place is the reviewer, the path,
// and the line.
const appComment = (changes: Partial<Finding> = {}, line: number | null = 4) => {
  const earlier = finding({title: 'Old words', body: 'Old body.', ...changes})
  return {
    body: formatFindingComment({
      finding: earlier,
      fingerprint: OLD_FINGERPRINT,
      repository,
      headSha: 'abc',
    }),
    path: earlier.path,
    line,
    user: {login: 'revisioncity[bot]'},
  }
}

const postWithComments = async (comments: unknown[], findings: Finding[]) => {
  const github = fakeGitHub(({path}) => (path === COMMENTS_PATH ? comments : {id: 1}))
  const posted = await postReview({
    request: github.request,
    repository,
    pullNumber: 7,
    headSha: 'abc',
    findings,
  })
  return {posted, calls: github.calls}
}

test('postReview gives a finding at the place of an earlier comment its fingerprint and posts nothing', async () => {
  const {posted, calls} = await postWithComments([appComment()], [finding()])

  expect(posted).toEqual({count: 0, inline: true, fingerprints: [OLD_FINGERPRINT]})
  expect(calls.map(({path}) => path)).toEqual([COMMENTS_PATH])
})

test.each([
  {name: 'another reviewer', comment: appComment({reviewerId: 'correctness'})},
  {name: 'another path', comment: appComment({path: 'src/b.ts'})},
  {name: 'another line', comment: appComment({}, 5)},
  {name: 'an outdated line', comment: appComment({}, null)},
  {name: 'another author', comment: {...appComment(), user: {login: 'someone'}}},
  {name: 'no author', comment: {...appComment(), user: null}},
  {
    name: 'no reviewer line',
    comment: {...appComment(), body: `<!-- revision-city:${OLD_FINGERPRINT} -->`},
  },
])('postReview posts a finding again when the earlier comment has $name', async ({comment}) => {
  const single = finding()

  const {posted, calls} = await postWithComments([comment], [single])

  expect(posted).toEqual({
    count: 1,
    inline: true,
    fingerprints: [await fingerprintFinding(single)],
  })
  expect(calls[1].body).toMatchObject({comments: [{path: 'src/a.ts', line: 4}]})
})

test.each([
  {name: 'as severe as', severity: 'high'},
  {name: 'less severe than', severity: 'medium'},
] as const)(
  'postReview gives a finding $name the earlier comment at its place the fingerprint of that comment',
  async ({severity}) => {
    const {posted} = await postWithComments([appComment()], [finding({severity})])

    expect(posted).toEqual({count: 0, inline: true, fingerprints: [OLD_FINGERPRINT]})
  },
)

// A maintainer can resolve the thread of a medium finding. A high finding at
// that place must still show and fail the check.
test('postReview posts a finding more severe than the earlier comment at its place', async () => {
  const severe = finding({severity: 'critical'})

  const {posted, calls} = await postWithComments([appComment()], [severe])

  expect(posted).toEqual({
    count: 1,
    inline: true,
    fingerprints: [await fingerprintFinding(severe)],
  })
  expect(calls[1].body).toMatchObject({comments: [{path: 'src/a.ts', line: 4}]})
})

test('postReview gives an earlier comment to one finding only', async () => {
  const first = finding()
  const second = finding({title: 'Second', startLine: 2})

  const {posted, calls} = await postWithComments([appComment()], [first, second])

  expect(posted).toEqual({
    count: 1,
    inline: true,
    fingerprints: [OLD_FINGERPRINT, await fingerprintFinding(second)],
  })
  expect(sentComments(calls[1].body).map(({body}) => body.split('\n')[2])).toEqual([
    '**high** (security): Second',
  ])
})

const sentCommentLinesSchema = z.object({comments: z.array(z.object({line: z.number()}))})

test('postReview posts the 50 most severe findings in one review', async () => {
  const github = fakeGitHub(({path}) => (path === COMMENTS_PATH ? [] : {id: 1}))
  const findings = [
    ...Array.from({length: 60}, (_, index) =>
      finding({severity: 'medium', startLine: index + 1, endLine: index + 1}),
    ),
    finding({severity: 'critical', startLine: 99, endLine: 99}),
  ]

  expect(
    await postReview({
      request: github.request,
      repository,
      pullNumber: 7,
      headSha: 'abc',
      findings,
    }),
  ).toMatchObject({count: 50, inline: true})
  const {comments} = sentCommentLinesSchema.parse(github.calls[1].body)
  expect(comments).toHaveLength(50)
  expect(comments[0].line).toBe(99)
})

test('postReview lists the findings in the review body when GitHub refuses the comments', async () => {
  const github = fakeGitHub(({path, body}) => {
    if (path === COMMENTS_PATH) {
      return []
    }
    if (typeof body === 'object' && body !== null && 'comments' in body) {
      throw new GitHubApiError(422, 'Line could not be resolved')
    }
    return {id: 2}
  })

  const count = await postReview({
    request: github.request,
    repository,
    pullNumber: 7,
    headSha: 'abc',
    findings: [finding()],
  })

  expect(count).toMatchObject({count: 1, inline: false})
  expect(github.calls[2]).toEqual({
    method: 'POST',
    path: REVIEWS_PATH,
    body: {
      commit_id: 'abc',
      event: 'COMMENT',
      body: [
        'Revision City posted 1 new finding. GitHub did not accept inline comments on these lines:',
        '',
        '- **high** `src/a.ts:4` (security): Token leaks',
      ].join('\n'),
    },
  })
})

test('postReview throws other GitHub failures', async () => {
  const github = fakeGitHub(({path}) => {
    if (path === COMMENTS_PATH) {
      return []
    }
    throw new GitHubApiError(500, 'Server error')
  })

  await expect(
    postReview({
      request: github.request,
      repository,
      pullNumber: 7,
      headSha: 'abc',
      findings: [finding()],
    }),
  ).rejects.toThrow('Server error')
})
