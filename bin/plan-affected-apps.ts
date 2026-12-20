#!/usr/bin/env bun
// Emits the GitHub Actions matrix of web-apps affected by a change, so the
// preview, deploy and screenshot refresh workflows fan out over exactly the
// apps that changed instead of one hand-written workflow per app. When a change
// touches repo-root tooling or affects no app, it emits every app in the
// matrix, because that change can change every build.
//
// Affectedness comes from `turbo ls --affected`, which walks the workspace
// dependency graph: touching packages/theme marks every app that depends on
// it, no path list required. The registry below adds what turbo cannot know --
// each app's worker name, smoke routes, and deploy CLI.
//
// Usage: bun bin/plan-affected-apps.ts <preview|deploy|snapshots>
//   TURBO_SCM_BASE / TURBO_SCM_HEAD scope the comparison (set by the caller).
//   Writes `apps=<json>` to GITHUB_OUTPUT when running under Actions, and
//   `<dir>=true|false` for each app with its own workflow of that kind.

import {appendFileSync} from 'node:fs'
import {resolve} from 'node:path'
import type {SmokeProbe} from './smoke-url'

// Where the apps live, as a path from the repo root: the prefix of every app
// path turbo reports.
export const APPS_DIR = 'workspaces/web-apps/apps'

export type OwnWorkflow = `.depot/workflows/${string}.yml`

export interface WebAppTarget {
  // Directory under APPS_DIR, and the tail of the package path turbo reports.
  readonly dir: string
  // The worker name (cloudflare.config.ts `worker.name`, or wrangler.toml
  // `name` for a wrangler app): the deploy target and the preview alias's base.
  readonly worker: string
  // Routes the preview smoke gate and the production smoke fetch,
  // comma-separated.
  readonly smokeRoutes: string
  // The CLI that uploads and deploys the worker. 'cf' -- the app's
  // cloudflare.config.ts; the build writes a Build Output that
  // `cf deploy --prebuilt` and `cf workers versions create --prebuilt` ship.
  // 'wrangler' -- the app's wrangler.toml (pkg.dog: Nuxt builds through Nitro,
  // not the Cloudflare vite plugin).
  readonly cli: 'cf' | 'wrangler'
  // 'matrix' -- the shared matrix covers the app; a workflow file -- the app has
  // its own workflow, because its lifecycle is different; 'none' -- no workflow.
  readonly preview: 'matrix' | 'none' | OwnWorkflow
  readonly deploy: 'matrix' | 'none' | OwnWorkflow
  // 'matrix' -- the screenshot refresh bot (bot-update-snapshots.yml) covers
  // the app; 'none' -- the app has no screenshot baselines.
  readonly snapshots: 'matrix' | 'none'
  // Suffix of this app's per-app Actions variables (SENTRY_DSN_<suffix>,
  // POSTHOG_KEY_<suffix>, SENTRY_PROJECT_<suffix>), which the deploy matrix
  // resolves by name instead of hardcoding one app's vars per workflow.
  readonly envSuffix: string
  // The cloudflare.config.ts mode of the dev worker, or '' for an app with only
  // a production worker. If set, previews build with `--mode <devMode>` and
  // upload as versions of the dev worker (`<worker>-<devMode>`), never of
  // production. So a preview never runs with the secrets of production.
  // revision.city previews share the GitHub App of the dev worker. The preview
  // e2e of monicandavid.com signs sessions with the throwaway key of the dev
  // worker. Main deploys the dev worker with production, so its stable URL
  // tracks this codebase. The build records the mode in its Build Output, and
  // the `--prebuilt` upload and deploy use it again.
  readonly devMode: string
  // ID of the production D1 database (the `DB` binding in
  // cloudflare.config.ts), '' for apps with no D1. The deploy applies the
  // pending migrations in the app's drizzle/ before `cf deploy`.
  readonly d1DatabaseId: string
  // ID of the dev worker's own D1 database, '' when the dev worker binds none.
  // The dev entry carries it as its `d1DatabaseId`, so the deploy applies the
  // same migrations there. Previews share this database and apply nothing.
  readonly devD1DatabaseId: string
  // Base URL of the live production site, from the first custom domain in the
  // app's config. The deploy smokes it after the deploy. '' for apps with no
  // custom domain, which skips that step. Only the production deploy entry
  // carries it: dev and preview entries carry ''.
  readonly productionUrl: string
  // Requests the production smoke sends after the pages pass, each with the
  // one status it must answer. No probe sends a credential or changes data.
  // Only the production deploy entry carries them: dev and preview entries
  // carry none (revision.city's dev worker binds no review Workflow, so its
  // webhook answers 503 by design).
  readonly probes: readonly SmokeProbe[]
}

// What the matrix jobs actually consume: a target plus the mode its build
// runs in ('' for the default), with `worker` already naming the worker that
// build targets.
export type WebAppMatrixEntry = WebAppTarget & {readonly mode: string}

// A base ref of all zeros is git's "no previous commit" sentinel, which push
// events carry for a new branch. Turbo cannot diff against it, so callers
// drop it and let turbo fall back to its own default.
export const isUsableScmBase = (base: string | undefined): base is string =>
  base !== undefined && base.length > 0 && !/^0+$/.test(base)

// Every web app. f311x deploys through alchemy, so its own workflows preview and
// deploy it, outside the matrix.
export const WEB_APP_TARGETS: readonly WebAppTarget[] = [
  {
    dir: 'alchemy-state-viewer',
    worker: 'alchemy-state-viewer',
    smokeRoutes: '/',
    cli: 'cf',
    preview: 'none',
    deploy: 'matrix',
    snapshots: 'none',
    envSuffix: 'ALCHEMY_STATE_VIEWER',
    devMode: '',
    d1DatabaseId: '',
    devD1DatabaseId: '',
    productionUrl: '',
    probes: [],
  },
  {
    dir: 'calendar-visualizer',
    worker: 'calendar-visualizer',
    smokeRoutes: '/',
    cli: 'cf',
    preview: 'matrix',
    deploy: 'matrix',
    snapshots: 'matrix',
    envSuffix: 'CALENDAR_VISUALIZER',
    devMode: '',
    d1DatabaseId: '',
    devD1DatabaseId: '',
    productionUrl: '',
    probes: [],
  },
  {
    dir: 'davidjfelix.com',
    worker: 'davidjfelix-com',
    smokeRoutes: '/',
    cli: 'cf',
    preview: 'matrix',
    deploy: 'matrix',
    snapshots: 'matrix',
    envSuffix: 'DAVIDJFELIX_COM',
    devMode: '',
    d1DatabaseId: '',
    devD1DatabaseId: '',
    productionUrl: 'https://davidjfelix.com',
    probes: [],
  },
  {
    dir: 'djf.io',
    worker: 'djf-io',
    smokeRoutes: '/,/blog',
    cli: 'cf',
    preview: 'matrix',
    deploy: 'matrix',
    snapshots: 'matrix',
    envSuffix: 'DJF_IO',
    devMode: '',
    d1DatabaseId: '',
    devD1DatabaseId: '',
    productionUrl: 'https://djf.io',
    probes: [],
  },
  {
    dir: 'f311x',
    worker: 'f311x',
    smokeRoutes: '/',
    cli: 'wrangler',
    preview: '.depot/workflows/cd-preview-f311x.yml',
    deploy: '.depot/workflows/cd-deploy-f311x.yml',
    snapshots: 'matrix',
    envSuffix: 'F311X',
    devMode: '',
    d1DatabaseId: '',
    devD1DatabaseId: '',
    productionUrl: '',
    probes: [],
  },
  {
    dir: 'forzamonica.com',
    worker: 'forzamonica-com',
    smokeRoutes: '/',
    cli: 'cf',
    preview: 'matrix',
    deploy: 'matrix',
    snapshots: 'matrix',
    envSuffix: 'FORZAMONICA_COM',
    devMode: '',
    d1DatabaseId: '',
    devD1DatabaseId: '',
    productionUrl: '',
    probes: [],
  },
  {
    dir: 'monicandavid.com',
    worker: 'monicandavid-com',
    smokeRoutes: '/',
    cli: 'cf',
    preview: 'matrix',
    deploy: 'matrix',
    snapshots: 'matrix',
    envSuffix: 'MONICANDAVID_COM',
    devMode: 'dev',
    d1DatabaseId: 'c9a92d20-9a49-4608-ae06-efc48d934cd3',
    devD1DatabaseId: '',
    productionUrl: 'https://monicandavid.com',
    probes: [],
  },
  {
    dir: 'onvibes.org',
    worker: 'onvibes-org',
    smokeRoutes: '/',
    cli: 'cf',
    preview: 'matrix',
    deploy: 'matrix',
    snapshots: 'matrix',
    envSuffix: 'ONVIBES_ORG',
    devMode: '',
    d1DatabaseId: '',
    devD1DatabaseId: '',
    productionUrl: 'https://onvibes.org',
    probes: [],
  },
  {
    dir: 'pkg.dog',
    worker: 'pkg-dog',
    smokeRoutes: '/',
    cli: 'wrangler',
    preview: 'matrix',
    deploy: 'matrix',
    snapshots: 'matrix',
    envSuffix: 'PKG_DOG',
    devMode: '',
    d1DatabaseId: '',
    devD1DatabaseId: '',
    productionUrl: 'https://pkg.dog',
    probes: [],
  },
  {
    dir: 'ravrun',
    worker: 'ravrun',
    smokeRoutes: '/',
    cli: 'cf',
    preview: 'matrix',
    deploy: 'matrix',
    snapshots: 'matrix',
    envSuffix: 'RAVRUN',
    devMode: '',
    d1DatabaseId: '',
    devD1DatabaseId: '',
    productionUrl: 'https://ravrun.com',
    probes: [],
  },
  {
    dir: 'revision.city',
    worker: 'revision-city',
    smokeRoutes: '/,/diffs,/inbox',
    cli: 'cf',
    preview: 'matrix',
    deploy: 'matrix',
    snapshots: 'matrix',
    envSuffix: 'REVISION_CITY',
    devMode: 'dev',
    d1DatabaseId: 'e62e3ce1-5045-4b3f-a557-b05a13b0095f',
    devD1DatabaseId: '049aa621-3f9d-4f84-84b5-a36140cac59d',
    productionUrl: 'https://revision.city',
    probes: [
      // Sign-in has its GitHub App credentials, its token key secret and its
      // database. The route always answers 200.
      {
        method: 'GET',
        path: '/api/auth/github/config',
        status: 200,
        bodyIncludes: '"configured":true',
      },
      // Reviews are set up: an unsigned delivery gets 401, not 503.
      {method: 'POST', path: '/api/github/webhook', status: 401},
    ],
  },
  {
    dir: 'startchi.com',
    worker: 'startchi-com',
    smokeRoutes: '/',
    cli: 'cf',
    preview: 'matrix',
    deploy: 'matrix',
    snapshots: 'matrix',
    envSuffix: 'STARTCHI_COM',
    devMode: '',
    d1DatabaseId: '',
    devD1DatabaseId: '',
    productionUrl: 'https://startchi.com',
    probes: [],
  },
]

export interface PlanAffectedParams {
  // Package paths turbo reported as affected, e.g.
  // ['workspaces/web-apps/apps/djf.io'].
  readonly affectedPaths: readonly string[]
  readonly kind: 'preview' | 'deploy' | 'snapshots'
  readonly targets?: readonly WebAppTarget[]
}

export const planAffected = ({
  affectedPaths,
  kind,
  targets = WEB_APP_TARGETS,
}: PlanAffectedParams): WebAppMatrixEntry[] => {
  const affected = new Set(affectedPaths)
  return targets
    .filter((target) => target[kind] === 'matrix' && affected.has(`${APPS_DIR}/${target.dir}`))
    .flatMap((target) => {
      const production = {
        ...target,
        mode: '',
        productionUrl: kind === 'deploy' ? target.productionUrl : '',
        probes: kind === 'deploy' ? target.probes : [],
      }
      // The refresh bot boots a production build on the runner, also for an
      // app whose preview is its dev mode.
      if (target.devMode === '' || kind === 'snapshots') {
        return [production]
      }
      const dev = {
        ...target,
        worker: `${target.worker}-${target.devMode}`,
        mode: target.devMode,
        d1DatabaseId: target.devD1DatabaseId,
        productionUrl: '',
        probes: [],
      }
      // A preview is a version of the dev worker only -- it must share the dev
      // GitHub App, never production's. A deploy ships both workers so the dev
      // worker's stable URL keeps tracking main.
      return kind === 'preview' ? [dev] : [production, dev]
    })
}

// The repo-root tooling that the preview and deploy workflows list under `paths`.
export const SHARED_DEPLOY_TOOLING = [
  'bin/**',
  '.depot/actions/preview-wrangler/**',
  '.depot/actions/setup-mise/**',
  '.depot/actions/setup-playwright/**',
  '.depot/actions/setup-web-apps/**',
  '.depot/workflows/cd-deploy-web-apps.yml',
  '.depot/workflows/cd-preview-web-apps.yml',
]

const sharedDeployToolingGlobs = SHARED_DEPLOY_TOOLING.map((path) => new Bun.Glob(path))

// Why the plan takes every app, or '' when it takes only the affected apps.
export type EveryAppReason =
  | ''
  | 'shared deploy tooling changed'
  | 'no app affected'
  | 'changed files unknown'

export type PlanAffectedOrAllParams = PlanAffectedParams & {
  // Paths from the repo root; undefined when git cannot list them.
  readonly changedFiles: readonly string[] | undefined
}

export interface OwnWorkflowApp {
  readonly dir: string
  readonly isPlanned: boolean
}

const isOwnWorkflow = (value: WebAppTarget['deploy']): value is OwnWorkflow =>
  value !== 'matrix' && value !== 'none'

const ownWorkflows = (target: WebAppTarget): OwnWorkflow[] =>
  [target.preview, target.deploy].filter(isOwnWorkflow)

const appPath = (target: WebAppTarget): string => `${APPS_DIR}/${target.dir}`

const whyEveryApp = ({
  affectedPaths,
  changedFiles,
}: Pick<PlanAffectedOrAllParams, 'affectedPaths' | 'changedFiles'>): EveryAppReason => {
  if (changedFiles?.some((file) => sharedDeployToolingGlobs.some((glob) => glob.match(file)))) {
    return 'shared deploy tooling changed'
  }
  if (!affectedPaths.some((path) => path.startsWith(`${APPS_DIR}/`))) {
    return 'no app affected'
  }
  if (changedFiles === undefined) {
    return 'changed files unknown'
  }
  return ''
}

// Turbo marks no app affected by repo-root tooling (bin/, the composite
// actions), but a tooling change can change every build. So the preview tests
// it on every app, and the deploy ships every app built with it.
export const planAffectedOrAll = ({
  affectedPaths,
  changedFiles,
  kind,
  targets = WEB_APP_TARGETS,
}: PlanAffectedOrAllParams): {
  readonly apps: WebAppMatrixEntry[]
  readonly ownWorkflowApps: OwnWorkflowApp[]
  readonly everyAppReason: EveryAppReason
} => {
  // An app's own workflows are deploy tooling for that app alone.
  const ownToolingPaths = targets
    .filter((target) => ownWorkflows(target).some((file) => changedFiles?.includes(file)))
    .map(appPath)
  const affected = [...affectedPaths, ...ownToolingPaths]
  const everyAppReason = whyEveryApp({affectedPaths: affected, changedFiles})
  const plannedPaths = everyAppReason === '' ? affected : targets.map(appPath)
  return {
    apps: planAffected({affectedPaths: plannedPaths, kind, targets}),
    ownWorkflowApps: targets
      .filter((target) => isOwnWorkflow(target[kind]))
      .map((target) => ({dir: target.dir, isPlanned: plannedPaths.includes(appPath(target))})),
    everyAppReason,
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

export const parseAffectedPaths = (stdout: string): string[] => {
  // `turbo ls` prefixes its JSON with a version banner line.
  const start = stdout.indexOf('{')
  if (start === -1) {
    return []
  }
  const parsed: unknown = JSON.parse(stdout.slice(start))
  const packages = isRecord(parsed) ? parsed.packages : undefined
  const items: unknown[] = isRecord(packages) && Array.isArray(packages.items) ? packages.items : []
  return items.flatMap((item) =>
    isRecord(item) && typeof item.path === 'string' && item.path !== '' ? [item.path] : [],
  )
}

if (import.meta.main) {
  const kind = process.argv[2]
  if (kind !== 'preview' && kind !== 'deploy' && kind !== 'snapshots') {
    console.error('::error::usage: plan-affected-apps.ts <preview|deploy|snapshots>')
    process.exit(1)
  }

  const repo = resolve(import.meta.dir, '..')
  // Drop an unusable base rather than letting turbo fail on it: without one,
  // turbo compares against its own default and the matrix still plans.
  const {TURBO_SCM_BASE, ...rest} = process.env
  const env = isUsableScmBase(TURBO_SCM_BASE) ? process.env : rest
  const turbo = Bun.spawnSync(['bun', 'run', 'turbo', 'ls', '--affected', '--output', 'json'], {
    cwd: repo,
    env,
  })
  if (!turbo.success) {
    console.error('::error::turbo ls --affected failed')
    console.error(turbo.stderr.toString())
    process.exit(1)
  }

  // The command that turbo runs for the same range, so both see the same files.
  const diffTree = ['git', 'diff-tree', '-r', '--name-only', '--no-commit-id', '-z', '--merge-base']
  const head = process.env.TURBO_SCM_HEAD || 'HEAD'
  const diff = isUsableScmBase(TURBO_SCM_BASE)
    ? Bun.spawnSync([...diffTree, '--end-of-options', TURBO_SCM_BASE, head], {cwd: repo})
    : undefined
  if (diff?.success === false) {
    console.error(`::warning::git diff-tree failed: ${diff.stderr.toString()}`)
  }

  const {apps, ownWorkflowApps, everyAppReason} = planAffectedOrAll({
    affectedPaths: parseAffectedPaths(turbo.stdout.toString()),
    changedFiles: diff?.success ? diff.stdout.toString().split('\0').filter(Boolean) : undefined,
    kind,
  })
  const names = apps.map((app) => app.dir).join(', ') || '(none)'
  const why = everyAppReason === '' ? '' : ` (${everyAppReason}, so every app)`
  console.log(`affected ${kind} apps: ${names}${why}`)
  const ownWorkflowOutputs = ownWorkflowApps.map(({dir, isPlanned}) => `${dir}=${isPlanned}`)
  console.log(`apps with their own ${kind} workflow: ${ownWorkflowOutputs.join(', ')}`)

  const output = process.env.GITHUB_OUTPUT
  if (output) {
    const lines = [`apps=${JSON.stringify(apps)}`, ...ownWorkflowOutputs]
    appendFileSync(output, lines.map((line) => `${line}\n`).join(''))
  }
}
