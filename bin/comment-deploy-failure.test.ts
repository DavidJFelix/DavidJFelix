import {expect, test} from 'bun:test'
import type {GhClient, GhResponse} from './github-api'
import {buildFailureComment, findMergedPull} from './comment-deploy-failure'

const repo = 'DavidJFelix/DavidJFelix'
const sha = 'de9b00c49af7982baa51a71d92be49491f53e744'
const pullsPath = `/repos/${repo}/commits/${sha}/pulls`
const jobUrl = 'https://depot.dev/orgs/o/workflows/w?job=j&attempt=a'

const ghAnswering =
  (answers: Record<string, GhResponse>): GhClient =>
  async (_method, path) =>
    answers[path] ?? {status: 404, body: 'Not Found'}

const pull = (number: number, mergeCommit: string | null, mergedAt: string | null) => ({
  number,
  merge_commit_sha: mergeCommit,
  merged_at: mergedAt,
})

test('the comment mentions the owner and names the deploy, the commit and the log', () => {
  expect(
    buildFailureComment({deployName: 'harness opencode', sha, owner: 'DavidJFelix', jobUrl}),
  ).toBe(
    '@DavidJFelix The harness opencode deploy of de9b00c failed, so production still runs the version from before this merge.\n' +
      '\n' +
      `Log: ${jobUrl}\n` +
      '\n' +
      'Fix the cause, or run the failed job again if the failure was by chance.',
  )
})

test('without a job address the comment still says where the log is', () => {
  const body = buildFailureComment({
    deployName: 'harness opencode',
    sha,
    owner: 'o',
    jobUrl: undefined,
  })

  expect(body).toContain('Log: the failed deploy job of this commit in Depot CI.')
})

test('the merged pull request is the one whose merge commit is the deployed commit', async () => {
  const gh = ghAnswering({
    [pullsPath]: {
      status: 200,
      body: [pull(1360, null, null), pull(1355, sha, '2026-12-18T22:14:19Z')],
    },
  })

  expect(await findMergedPull({gh, repo, sha})).toBe(1355)
})

test('a commit with no merged pull request finds none', async () => {
  const gh = ghAnswering({[pullsPath]: {status: 200, body: [pull(1360, null, null)]}})

  expect(await findMergedPull({gh, repo, sha})).toBeUndefined()
})

test('a failed lookup throws with the status', async () => {
  const gh = ghAnswering({[pullsPath]: {status: 403, body: 'rate limited'}})

  await expect(findMergedPull({gh, repo, sha})).rejects.toThrow('HTTP 403 rate limited')
})
