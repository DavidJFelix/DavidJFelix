#!/usr/bin/env bun
// Upserts a single "sticky" PR comment with the preview URL and per-stage
// status (deploy, smoke, screenshots). Idempotent across pushes: scans ALL
// comment pages for bot comments that start with the per-app marker, edits the
// first match, and deletes any duplicates. Shared by every preview
// workflow -- the app-specific marker, heading, and teardown note come from
// PREVIEW_MARKER / PREVIEW_TITLE / PREVIEW_FOOTER; the stage outcomes come from
// PREVIEW_DEPLOY_OUTCOME / PREVIEW_SMOKE_OUTCOME / PREVIEW_E2E_OUTCOME (the
// steps' `outcome` values). The deployed-app link renders whenever the deploy
// step itself succeeded, so a failing smoke test or screenshot suite never
// hides the URL needed to investigate it. Uses the Actions-provided
// GITHUB_TOKEN (needs `pull-requests: write`).

import type {GhClient} from './github-api'
import * as z from 'zod'
import {ghError, isOk, listAll, makeGhClient} from './github-api'

export interface CommentBodyParams {
  marker: string
  title: string
  footer: string
  url: string | undefined
  deployOutcome: string | undefined
  smokeOutcome: string | undefined
  e2eOutcome: string | undefined
}

function stageStatus(outcome: string | undefined): string {
  if (outcome === 'success') {
    return '✅ passed'
  }
  if (outcome === 'failure') {
    return '❌ failed'
  }
  return '_skipped_'
}

export function buildCommentBody(params: CommentBodyParams): string {
  const {marker, title, footer, url, deployOutcome, smokeOutcome, e2eOutcome} = params
  // The link is keyed to the DEPLOY outcome alone: a deployed preview stays
  // linkable while smoke or screenshots fail, which is exactly when someone
  // needs to open it and see what is wrong.
  const preview =
    deployOutcome === 'success'
      ? (url ?? '_deployed, but no preview URL was captured — see the workflow logs_')
      : '_deploy failed — see the workflow logs_'
  return (
    `${marker}\n### ${title}\n\n` +
    `- Preview: ${preview}\n` +
    `- Smoke: ${stageStatus(smokeOutcome)}\n` +
    `- Screenshots: ${stageStatus(e2eOutcome)}\n\n` +
    `_${footer}_`
  )
}

interface UpsertParams {
  gh: GhClient
  repo: string
  prNumber: string
  marker: string
  body: string
}

const commentSchema = z.object({
  id: z.number(),
  body: z.string().optional(),
  user: z.object({type: z.string().optional()}).nullish(),
})
type Comment = z.infer<typeof commentSchema>

const commentPageSchema = z.array(commentSchema)

// Only an app installed on the repository posts as a Bot. A person who posts or
// quotes the marker must not take over the sticky comment or lose theirs.
const isStickyComment = (comment: Comment, marker: string): boolean =>
  comment.user?.type === 'Bot' && comment.body?.startsWith(marker) === true

export async function upsertStickyComment(params: UpsertParams): Promise<void> {
  const {gh, repo, prNumber, marker, body} = params

  // The list is oldest first with no sort option, so the sticky comment can be
  // past page 1 on a PR with more than 100 comments.
  const comments = await listAll({
    gh,
    path: `/repos/${repo}/issues/${prNumber}/comments`,
    items: (page) => commentPageSchema.parse(page),
  })

  // The oldest marked comment stays, so the sticky comment keeps its place in
  // the thread.
  const [keep, ...duplicates] = comments.filter((comment) => isStickyComment(comment, marker))
  await Promise.all(
    duplicates.map(async (dup) => {
      const path = `/repos/${repo}/issues/comments/${dup.id}`
      const res = await gh('DELETE', path)
      // A concurrent run or a person can delete the duplicate first; a 404 means
      // the comment is already gone, which is the goal.
      if (!isOk(res) && res.status !== 404) {
        throw ghError('DELETE', path, res)
      }
    }),
  )
  const [method, path] = keep
    ? ['PATCH', `/repos/${repo}/issues/comments/${keep.id}`]
    : ['POST', `/repos/${repo}/issues/${prNumber}/comments`]
  const res = await gh(method, path, {body})
  if (!isOk(res)) {
    throw ghError(method, path, res)
  }

  const removed = duplicates.length
  console.log(
    `preview comment ${keep ? 'updated' : 'created'}${
      removed ? ` (removed ${removed} duplicate${removed > 1 ? 's' : ''})` : ''
    }`,
  )
}

if (import.meta.main) {
  await main()
}

async function main(): Promise<void> {
  const token = process.env.GITHUB_TOKEN
  // GITHUB_REPOSITORY is Actions-provided, owner/name.
  const repo = process.env.GITHUB_REPOSITORY
  const prNumber = process.env.PR_NUMBER
  const marker = process.env.PREVIEW_MARKER

  if (!token || !repo || !prNumber || !marker) {
    console.error(
      '::error::GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER and PREVIEW_MARKER are required',
    )
    process.exit(1)
  }

  const body = buildCommentBody({
    marker,
    title: process.env.PREVIEW_TITLE ?? 'Preview',
    footer:
      process.env.PREVIEW_FOOTER ??
      `Preview version \`pr-${prNumber}\`; replaced on each push, inert once this PR closes.`,
    url: process.env.PREVIEW_URL || undefined,
    deployOutcome: process.env.PREVIEW_DEPLOY_OUTCOME,
    smokeOutcome: process.env.PREVIEW_SMOKE_OUTCOME,
    e2eOutcome: process.env.PREVIEW_E2E_OUTCOME,
  })

  const gh = makeGhClient({token, userAgent: 'preview-comment'})
  await upsertStickyComment({gh, repo, prNumber, marker, body})
}
