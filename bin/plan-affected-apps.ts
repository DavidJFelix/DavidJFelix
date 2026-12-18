#!/usr/bin/env bun
// Emits the GitHub Actions matrix of web-apps affected by a change, so the
// preview and deploy workflows fan out over exactly the apps that changed
// instead of one hand-written workflow per app. When a change touches repo-root
// tooling or affects no app, it emits every app in the matrix, because that
// change can change every build.
//
// Affectedness comes from `turbo ls --affected`, which walks the workspace
// dependency graph: touching packages/theme marks every app that depends on
// it, no path list required. The registry below adds what turbo cannot know --
// each app's worker name, smoke routes, and deploy CLI.
//
// Usage: bun bin/plan-affected-apps.ts <preview|deploy>
//   TURBO_SCM_BASE / TURBO_SCM_HEAD scope the comparison (set by the caller).
//   Writes `apps=<json>` to GITHUB_OUTPUT when running under Actions.

import {appendFileSync} from 'node:fs'
import {resolve} from 'node:path'
import type {SmokeProbe} from './smoke-url'

// Where the apps live, as a path from the repo root: the prefix of every app
// path turbo reports.
export const APPS_DIR = 'workspaces/web-apps/apps'

export type WebAppTarget = {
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
  // 'matrix' -- the shared matrix covers the app; 'none' -- the app has its own
  // workflow, because its lifecycle is different.
  readonly preview: 'matrix' | 'none'
  readonly deploy: 'matrix' | 'none'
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
  // pending migrations in the app's drizzle/ before `cf deploy`. Dev workers
  // bind no D1, so their matrix entries carry ''.
  readonly d1DatabaseId: string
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

// The apps whose preview/deploy shape is uniform enough to share a matrix.
// f311x deploys through alchemy, so it keeps its own workflows and sits out
// here.
export const WEB_APP_TARGETS: readonly WebAppTarget[] = [
  {
    dir: 'alchemy-state-viewer',
    worker: 'alchemy-state-viewer',
    smokeRoutes: '/',
    cli: 'cf',
    preview: 'none',
    deploy: 'matrix',
    envSuffix: 'ALCHEMY_STATE_VIEWER',
    devMode: '',
    d1DatabaseId: '',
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
    envSuffix: 'CALENDAR_VISUALIZER',
    devMode: '',
    d1DatabaseId: '',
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
    envSuffix: 'DAVIDJFELIX_COM',
    devMode: '',
    d1DatabaseId: '',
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
    envSuffix: 'DJF_IO',
    devMode: '',
    d1DatabaseId: '',
    productionUrl: '',
    probes: [],
  },
  {
    dir: 'f311x',
    worker: 'f311x',
    smokeRoutes: '/',
    cli: 'wrangler',
    preview: 'none',
    deploy: 'none',
    envSuffix: 'F311X',
    devMode: '',
    d1DatabaseId: '',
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
    envSuffix: 'FORZAMONICA_COM',
    devMode: '',
    d1DatabaseId: '',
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
    envSuffix: 'MONICANDAVID_COM',
    devMode: 'dev',
    d1DatabaseId: 'c9a92d20-9a49-4608-ae06-efc48d934cd3',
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
    envSuffix: 'ONVIBES_ORG',
    devMode: '',
    d1DatabaseId: '',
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
    envSuffix: 'PKG_DOG',
    devMode: '',
    d1DatabaseId: '',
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
    envSuffix: 'RAVRUN',
    devMode: '',
    d1DatabaseId: '',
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
    envSuffix: 'REVISION_CITY',
    devMode: 'dev',
    d1DatabaseId: 'e62e3ce1-5045-4b3f-a557-b05a13b0095f',
    productionUrl: 'https://revision.city',
    probes: [
      // Sign-in has its GitHub App credentials. The route always answers 200.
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
    envSuffix: 'STARTCHI_COM',
    devMode: '',
    d1DatabaseId: '',
    productionUrl: 'https://startchi.com',
    probes: [],
  },
]

export type PlanAffectedParams = {
  // Package paths turbo reported as affected, e.g.
  // ['workspaces/web-apps/apps/djf.io'].
  readonly affectedPaths: readonly string[]
  readonly kind: 'preview' | 'deploy'
  readonly targets?: readonly WebAppTarget[]
}

export const planAffected = ({
  affectedPaths,
  kind,
  targets = WEB_APP_TARGETS,
}: PlanAffectedParams): WebAppMatrixEntry[] => {
  const affected = new Set(affectedPaths)
  return targets
    .filter((target) => target[kind] !== 'none' && affected.has(`${APPS_DIR}/${target.dir}`))
    .flatMap((target) => {
      const production = {
        ...target,
        mode: '',
        productionUrl: kind === 'deploy' ? target.productionUrl : '',
        probes: kind === 'deploy' ? target.probes : [],
      }
      if (target.devMode === '') {
        return [production]
      }
      const dev = {
        ...target,
        worker: `${target.worker}-${target.devMode}`,
        mode: target.devMode,
        d1DatabaseId: '',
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

// Why the plan takes every app in the matrix, or '' when it takes only the
// affected apps.
export type EveryAppReason =
  | ''
  | 'shared deploy tooling changed'
  | 'no app affected'
  | 'changed files unknown'

export type PlanAffectedOrAllParams = PlanAffectedParams & {
  // Paths from the repo root; undefined when git cannot list them.
  readonly changedFiles: readonly string[] | undefined
}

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
// it on every app in the matrix, and the deploy ships every app built with it.
export const planAffectedOrAll = ({
  affectedPaths,
  changedFiles,
  kind,
  targets = WEB_APP_TARGETS,
}: PlanAffectedOrAllParams): {
  readonly apps: WebAppMatrixEntry[]
  readonly everyAppReason: EveryAppReason
} => {
  const everyAppReason = whyEveryApp({affectedPaths, changedFiles})
  const plannedPaths =
    everyAppReason === '' ? affectedPaths : targets.map((target) => `${APPS_DIR}/${target.dir}`)
  return {apps: planAffected({affectedPaths: plannedPaths, kind, targets}), everyAppReason}
}

type TurboPackageList = {
  readonly packages?: {readonly items?: readonly {readonly path?: string}[]}
}

export const parseAffectedPaths = (stdout: string): string[] => {
  // `turbo ls` prefixes its JSON with a version banner line.
  const start = stdout.indexOf('{')
  if (start === -1) {
    return []
  }
  const parsed = JSON.parse(stdout.slice(start)) as TurboPackageList
  return (parsed.packages?.items ?? []).flatMap((item) => (item.path ? [item.path] : []))
}

if (import.meta.main) {
  const kind = process.argv[2]
  if (kind !== 'preview' && kind !== 'deploy') {
    console.error('::error::usage: plan-affected-apps.ts <preview|deploy>')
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

  const {apps, everyAppReason} = planAffectedOrAll({
    affectedPaths: parseAffectedPaths(turbo.stdout.toString()),
    changedFiles: diff?.success ? diff.stdout.toString().split('\0').filter(Boolean) : undefined,
    kind,
  })
  const names = apps.map((app) => app.dir).join(', ') || '(none)'
  const why = everyAppReason === '' ? '' : ` (${everyAppReason}, so every app)`
  console.log(`affected ${kind} apps: ${names}${why}`)

  const output = process.env.GITHUB_OUTPUT
  if (output) {
    appendFileSync(output, `apps=${JSON.stringify(apps)}\n`)
  }
}
