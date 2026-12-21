#!/usr/bin/env bun
// Posts a PR comment linking the pull request and its commits to the
// revision.city diff viewer (https://revision.city/diffs/<owner>/<repo>/...).
// One new comment per event, on purpose -- the thread becomes a log of what
// each push changed, so there is no sticky-comment upsert here. On `opened`
// every commit in the PR is listed; on `synchronize` only the commits new since
// the previous head: the before...after compare, intersected with the PR's own
// commits so a rebase onto main or a merge from main does not drag main's
// history into the list. When GitHub can no longer compare against `before` (a
// force-push whose old head has since been collected), every commit in the PR
// is listed instead. Uses the Actions-provided GITHUB_TOKEN (needs
// `pull-requests: write`).

import type {GhClient} from './github-api'
import * as z from 'zod'
import {ghError, listAll, makeGhClient, paginate} from './github-api'

export const REVISION_CITY_DIFFS = 'https://revision.city/diffs'

export interface CommitLink {
  readonly sha: string
  readonly title: string
}

export interface CommentBodyParams {
  // owner/name exactly as GitHub reports it (GITHUB_REPOSITORY), so the
  // revision.city path keeps the repository's casing.
  readonly repo: string
  readonly prNumber: string
  readonly prTitle: string
  readonly commits: readonly CommitLink[]
}

// Titles land inside `[...]` link text, where an unbalanced bracket breaks the
// link and inline markup (emphasis, code, raw HTML) would render instead of the
// words. GFM treats a backslash before any ASCII punctuation as a literal.
export function escapeLinkText(text: string): string {
  return text.replace(/[\\`*_[\]<>~]/g, (char) => `\\${char}`)
}

// The first line of a commit message, as git shows it in one-line logs.
export function commitTitle(message: string): string {
  return (message.split(/\r?\n/, 1)[0] ?? '').trim()
}

export function buildCommentBody(params: CommentBodyParams): string {
  const {repo, prNumber, prTitle, commits} = params
  const lines = [
    'See this change in revision.city:',
    '',
    `- [PR #${prNumber} - ${escapeLinkText(prTitle)}](${REVISION_CITY_DIFFS}/${repo}/pull/${prNumber})`,
    ...commits.map(
      ({sha, title}) =>
        `- [Commit ${sha.slice(0, 7)} - ${escapeLinkText(title)}](${REVISION_CITY_DIFFS}/${repo}/commit/${sha})`,
    ),
  ]
  return lines.join('\n')
}

const apiCommitSchema = z.object({sha: z.string(), commit: z.object({message: z.string()})})
type ApiCommit = z.infer<typeof apiCommitSchema>

const apiCommitPageSchema = z.array(apiCommitSchema)

const comparisonSchema = z.object({commits: apiCommitPageSchema})

const toCommitLinks = (commits: readonly ApiCommit[]): CommitLink[] =>
  commits.map(({sha, commit}) => ({sha, title: commitTitle(commit.message)}))

interface PullParams {
  readonly gh: GhClient
  readonly repo: string
  readonly prNumber: string
}

// Every commit in the PR, oldest first (GitHub caps this list at 250).
async function listPullCommits(params: PullParams): Promise<CommitLink[]> {
  const {gh, repo, prNumber} = params
  const commits = await listAll({
    gh,
    path: `/repos/${repo}/pulls/${prNumber}/commits`,
    items: (body) => apiCommitPageSchema.parse(body),
  })
  return toCommitLinks(commits)
}

interface CompareParams {
  readonly gh: GhClient
  readonly repo: string
  readonly before: string
  readonly after: string
}

// The SHAs reachable from `after` but not from `before` -- what this push
// added. `undefined` when GitHub cannot resolve the comparison: after a
// force-push the old head can be unreachable, and GitHub answers 404 (unknown
// commit) or 422 (not comparable) rather than an empty list.
async function listPushedShas(params: CompareParams): Promise<Set<string> | undefined> {
  const {gh, repo, before, after} = params
  const path = `/repos/${repo}/compare/${before}...${after}`
  const page = await paginate({
    gh,
    path,
    items: (body) => comparisonSchema.parse(body).commits,
  })
  if (page.ok) {
    return new Set(page.items.map(({sha}) => sha))
  }
  if (page.failure.status === 404 || page.failure.status === 422) {
    return undefined
  }
  throw ghError('GET', path, page.failure)
}

export interface ChangedCommitsParams {
  readonly gh: GhClient
  readonly repo: string
  readonly prNumber: string
  // The pull_request event's `action`: `synchronize` narrows to the push.
  readonly action: string
  // The event's `before` / `after` heads; only `synchronize` carries them.
  readonly before: string | undefined
  readonly after: string | undefined
}

// The commits a comment should link for this event: on `synchronize`, the
// PR's commits that this push introduced; otherwise every commit in the PR.
export async function resolveChangedCommits(params: ChangedCommitsParams): Promise<CommitLink[]> {
  const {gh, repo, prNumber, action, before, after} = params
  const pullCommits = await listPullCommits({gh, repo, prNumber})
  if (action !== 'synchronize' || !before || !after) {
    return pullCommits
  }
  const pushed = await listPushedShas({gh, repo, before, after})
  if (pushed === undefined) {
    console.log(
      `::notice::GitHub could not compare ${before.slice(0, 7)}...${after.slice(0, 7)}; listing every commit in the PR`,
    )
    return pullCommits
  }
  return pullCommits.filter(({sha}) => pushed.has(sha))
}

if (import.meta.main) {
  await main()
}

async function main(): Promise<void> {
  const token = process.env.GITHUB_TOKEN
  // GITHUB_REPOSITORY is Actions-provided, owner/name.
  const repo = process.env.GITHUB_REPOSITORY
  const prNumber = process.env.PR_NUMBER
  const prTitle = process.env.PR_TITLE
  const action = process.env.PR_ACTION

  if (!token || !repo || !prNumber || !prTitle || !action) {
    console.error(
      '::error::GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER, PR_TITLE and PR_ACTION are required',
    )
    process.exit(1)
  }

  const gh = makeGhClient({token, userAgent: 'revision-city-links'})
  const commits = await resolveChangedCommits({
    gh,
    repo,
    prNumber,
    action,
    before: process.env.PUSH_BEFORE,
    after: process.env.PUSH_AFTER,
  })
  const body = buildCommentBody({repo, prNumber, prTitle, commits})

  const path = `/repos/${repo}/issues/${prNumber}/comments`
  const res = await gh('POST', path, {body})
  if (res.status !== 201) {
    throw ghError('POST', path, res)
  }
  console.log(
    `revision.city links comment posted (${commits.length} commit${commits.length === 1 ? '' : 's'})`,
  )
}
