#!/usr/bin/env bun
// The push job of bot-update-snapshots.yml. Each refresh job ran one app's
// suite with a read-only token and uploaded its changed baselines as a patch.
// This job has the write token, so it commits only files in a `*-snapshots`
// folder of a planned app.

import {$} from 'bun'
import {APPS_DIR} from './plan-affected-apps'

export interface BaselinePathParams {
  readonly path: string
  readonly dirs: readonly string[]
}

export const isBaselinePath = ({path, dirs}: BaselinePathParams): boolean =>
  (path.split('/').at(-2) ?? '').endsWith('-snapshots') &&
  dirs.some((dir) => path.startsWith(`${APPS_DIR}/${dir}/`))

export interface RefreshResult {
  readonly updated: readonly string[]
  readonly unchanged: readonly string[]
  readonly failed: readonly string[]
}

const list = (dirs: readonly string[]): string =>
  new Intl.ListFormat('en', {type: 'conjunction'}).format(dirs)

export const commitMessage = ({updated}: Pick<RefreshResult, 'updated'>): string =>
  updated.length === 1
    ? `test(${updated[0]}): update Playwright visual baselines`
    : `test(web-apps): update Playwright visual baselines of ${list(updated)}`

export interface ReportParams extends RefreshResult {
  readonly pushedCommit: string | undefined
  readonly jobUrl: string | undefined
}

export const reportBody = ({
  updated,
  unchanged,
  failed,
  pushedCommit,
  jobUrl,
}: ReportParams): string => {
  if (updated.length + unchanged.length + failed.length === 0) {
    return 'This PR touches no app with Playwright baselines, so the bot changed nothing.'
  }
  return [
    updated.length > 0
      ? `Updated the Playwright baselines of ${list(updated)} in ${pushedCommit}. The push starts the checks of this PR again.`
      : '',
    unchanged.length > 0 ? `The baselines of ${list(unchanged)} already match.` : '',
    failed.length > 0
      ? `The refresh of ${list(failed)} failed, so its baselines did not change.${jobUrl ? ` Run: ${jobUrl}` : ''}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

// Where download-artifact (merge-multiple) puts the patch of each refresh job.
const patchFile = (dir: string): string => `${process.env.RUNNER_TEMP}/snapshots/${dir}.patch`

const applyPatches = async (dirs: readonly string[]): Promise<RefreshResult> => {
  const sizes = await Promise.all(
    dirs.map(async (dir) => {
      const patch = Bun.file(patchFile(dir))
      return {dir, size: (await patch.exists()) ? patch.size : undefined}
    }),
  )
  const updated = sizes.filter(({size}) => size !== undefined && size > 0).map(({dir}) => dir)
  if (updated.length > 0) {
    await $`git apply --index ${updated.map(patchFile)}`
  }
  const staged = (await $`git diff --cached --name-only --no-renames -z`.text())
    .split('\0')
    .filter(Boolean)
  const refused = staged.filter((path) => !isBaselinePath({path, dirs}))
  if (refused.length > 0) {
    throw new Error(`A patch changes files outside the baseline folders: ${refused.join(', ')}`)
  }
  return {
    updated,
    unchanged: sizes.filter(({size}) => size === 0).map(({dir}) => dir),
    failed: sizes.filter(({size}) => size === undefined).map(({dir}) => dir),
  }
}

const appDirsOfPlan = (json: string): string[] => {
  const plan: unknown = JSON.parse(json)
  if (!Array.isArray(plan)) {
    throw new TypeError('SNAPSHOT_APPS is not a list')
  }
  return plan.map((app: unknown) => {
    if (typeof app !== 'object' || app === null || !('dir' in app) || typeof app.dir !== 'string') {
      throw new TypeError('An entry of SNAPSHOT_APPS has no dir')
    }
    return app.dir
  })
}

interface PushCommitParams {
  readonly message: string
  readonly token: string
  readonly repo: string
  readonly branch: string
}

const pushCommit = async ({message, token, repo, branch}: PushCommitParams): Promise<string> => {
  const bot = 'github-actions[bot]'
  await $`git -c user.name=${bot} -c user.email=41898282+${bot}@users.noreply.github.com commit --no-verify -m ${message}`
  // The checkout keeps no credential. gh's git helper reads the token from GH_TOKEN, so it is not
  // in the push URL or argument list.
  const env = {...process.env, GH_TOKEN: token}
  await $`gh auth setup-git`.env(env)
  await $`git push https://github.com/${repo}.git HEAD:refs/heads/${branch}`.env(env)
  return (await $`git rev-parse --short HEAD`.text()).trim()
}

if (import.meta.main) {
  const {GITHUB_TOKEN, GITHUB_REPOSITORY, HEAD_REF, PR_NUMBER, SNAPSHOT_APPS} = process.env
  if (!GITHUB_TOKEN || !GITHUB_REPOSITORY || !HEAD_REF || !PR_NUMBER || !SNAPSHOT_APPS) {
    throw new Error(
      'GITHUB_TOKEN, GITHUB_REPOSITORY, HEAD_REF, PR_NUMBER and SNAPSHOT_APPS are required',
    )
  }
  const dirs = appDirsOfPlan(SNAPSHOT_APPS)
  const result = await applyPatches(dirs)

  const pushedCommit =
    result.updated.length > 0
      ? await pushCommit({
          message: commitMessage(result),
          token: GITHUB_TOKEN,
          repo: GITHUB_REPOSITORY,
          branch: HEAD_REF,
        })
      : undefined

  const body = reportBody({...result, pushedCommit, jobUrl: process.env.DEPOT_JOB_URL})
  const response = await fetch(
    `https://api.github.com/repos/${GITHUB_REPOSITORY}/issues/${PR_NUMBER}/comments`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${GITHUB_TOKEN}`,
        accept: 'application/vnd.github+json',
        'user-agent': 'bot-update-snapshots',
      },
      body: JSON.stringify({body}),
    },
  )
  if (!response.ok) {
    throw new Error(
      `Comment on PR ${PR_NUMBER} -> HTTP ${response.status} ${await response.text()}`,
    )
  }
  console.log(body)
}
