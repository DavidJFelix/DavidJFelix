#!/usr/bin/env bun
// Comments on the pull request that merged a main commit when the deploy of
// that commit fails, because a red check on main alone reaches nobody. Uses the
// Actions-provided GITHUB_TOKEN (needs `pull-requests: write`).

import type {GhClient} from './github-api'
import {ghError, isOk, makeGhClient} from './github-api'

export interface FailureCommentParams {
  readonly deployName: string
  readonly sha: string
  readonly owner: string
  readonly jobUrl: string | undefined
}

export function buildFailureComment({
  deployName,
  sha,
  owner,
  jobUrl,
}: FailureCommentParams): string {
  return [
    `@${owner} The ${deployName} deploy of ${sha.slice(0, 7)} failed, so production still runs the version from before this merge.`,
    '',
    jobUrl ? `Log: ${jobUrl}` : 'Log: the failed deploy job of this commit in Depot CI.',
    '',
    'Fix the cause, or run the failed job again if the failure was by chance.',
  ].join('\n')
}

interface ApiPull {
  readonly number: number
  readonly merge_commit_sha: string | null
  readonly merged_at: string | null
}

const isApiPull = (value: unknown): value is ApiPull =>
  typeof value === 'object' &&
  value !== null &&
  'number' in value &&
  'merge_commit_sha' in value &&
  'merged_at' in value

export interface FindMergedPullParams {
  readonly gh: GhClient
  readonly repo: string
  readonly sha: string
}

// GitHub also lists an open pull request that contains the commit, so match the
// merge commit. A direct push to main has no pull request.
export async function findMergedPull({
  gh,
  repo,
  sha,
}: FindMergedPullParams): Promise<number | undefined> {
  const path = `/repos/${repo}/commits/${sha}/pulls`
  const res = await gh('GET', path)
  if (!isOk(res)) {
    throw ghError('GET', path, res)
  }
  const pulls = Array.isArray(res.body) ? res.body.filter(isApiPull) : []
  return pulls.find((pull) => pull.merge_commit_sha === sha && pull.merged_at !== null)?.number
}

if (import.meta.main) {
  await main()
}

async function main(): Promise<void> {
  const token = process.env.GITHUB_TOKEN
  const repo = process.env.GITHUB_REPOSITORY
  const sha = process.env.GITHUB_SHA
  const deployName = process.env.DEPLOY_NAME
  if (!token || !repo || !sha || !deployName) {
    console.error(
      '::error::GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA and DEPLOY_NAME are required',
    )
    process.exit(1)
  }

  const gh = makeGhClient({token, userAgent: 'comment-deploy-failure'})
  const prNumber = await findMergedPull({gh, repo, sha})
  if (prNumber === undefined) {
    console.error(`::error::No merged pull request has ${sha} as its merge commit, so no comment`)
    process.exit(1)
  }

  const [owner = repo] = repo.split('/')
  const body = buildFailureComment({
    deployName,
    sha,
    owner,
    jobUrl: process.env.DEPOT_JOB_URL,
  })
  const path = `/repos/${repo}/issues/${prNumber}/comments`
  const res = await gh('POST', path, {body})
  if (res.status !== 201) {
    throw ghError('POST', path, res)
  }
  console.log(`Deploy failure comment posted on #${prNumber}`)
}
