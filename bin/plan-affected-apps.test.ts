import {expect, test} from 'bun:test'
import {
  type PlanAffectedParams,
  APPS_DIR,
  WEB_APP_TARGETS,
  type WebAppTarget,
  isUsableScmBase,
  parseAffectedPaths,
  planAffected,
  planAffectedOrAll,
} from './plan-affected-apps'

const target = (overrides: Partial<WebAppTarget> = {}): WebAppTarget => ({
  dir: 'example.com',
  worker: 'example-com',
  smokeRoutes: '/',
  cli: 'cf',
  preview: 'matrix',
  deploy: 'matrix',
  snapshots: 'matrix',
  envSuffix: 'EXAMPLE_COM',
  devMode: '',
  d1DatabaseId: '',
  productionUrl: '',
  probes: [],
  ...overrides,
})

test('selects only the apps turbo reported as affected', () => {
  const targets = [target({dir: 'djf.io'}), target({dir: 'ravrun'})]

  expect(planAffected({affectedPaths: [`${APPS_DIR}/ravrun`], kind: 'preview', targets})).toEqual([
    {...targets[1], mode: ''},
  ])
})

test('previews an app with a dev mode as its dev worker only', () => {
  // A preview must be a version of the dev worker so it never runs against
  // production's secrets: revision.city's GitHub App for the proxied sign-in,
  // monicandavid.com's session-signing key.
  const targets = [target({devMode: 'dev'})]

  expect(
    planAffected({affectedPaths: [`${APPS_DIR}/example.com`], kind: 'preview', targets}),
  ).toEqual([{...targets[0], worker: 'example-com-dev', mode: 'dev'}])
})

test('deploys an app with a dev mode as both workers', () => {
  // The dev worker's stable URL is the OAuth proxy for previews, so it has to
  // keep tracking main alongside the production deploy.
  const targets = [target({devMode: 'dev'})]

  expect(
    planAffected({affectedPaths: [`${APPS_DIR}/example.com`], kind: 'deploy', targets}),
  ).toEqual([
    {...targets[0], mode: ''},
    {...targets[0], worker: 'example-com-dev', mode: 'dev'},
  ])
})

test('refreshes the screenshots of an app with a dev mode once, from a production build', () => {
  const targets = [target({devMode: 'dev'})]

  expect(
    planAffected({affectedPaths: [`${APPS_DIR}/example.com`], kind: 'snapshots', targets}),
  ).toEqual([{...targets[0], mode: '', productionUrl: '', probes: []}])
})

test('keeps the D1 database on the production entry only', () => {
  // The deploy applies migrations for the entry's database. The dev worker
  // binds no D1, so its entry must not apply production's migrations again.
  const targets = [target({devMode: 'dev', d1DatabaseId: 'example-id'})]

  expect(
    planAffected({affectedPaths: [`${APPS_DIR}/example.com`], kind: 'deploy', targets}).map(
      (entry) => entry.d1DatabaseId,
    ),
  ).toEqual(['example-id', ''])
})

test('keeps the production URL on the production deploy entry only', () => {
  // The deploy smokes the entry's production URL. The dev worker and the
  // previews do not serve the custom domain, so their entries must skip it.
  const withDev = [target({devMode: 'dev', productionUrl: 'https://example.com'})]
  const productionOnly = [target({productionUrl: 'https://example.com'})]
  const urls = (params: Omit<PlanAffectedParams, 'affectedPaths'>) =>
    planAffected({affectedPaths: [`${APPS_DIR}/example.com`], ...params}).map(
      (entry) => entry.productionUrl,
    )

  expect(urls({kind: 'deploy', targets: withDev})).toEqual(['https://example.com', ''])
  expect(urls({kind: 'deploy', targets: productionOnly})).toEqual(['https://example.com'])
  expect(urls({kind: 'preview', targets: withDev})).toEqual([''])
  expect(urls({kind: 'preview', targets: productionOnly})).toEqual([''])
})

test('keeps the probes on the production deploy entry only', () => {
  // The dev worker binds no review Workflow, so its webhook answers 503 by
  // design, and previews do not serve the custom domain.
  const probes = [{method: 'POST', path: '/hook', status: 401}]
  const withDev = [target({devMode: 'dev', productionUrl: 'https://example.com', probes})]
  const plannedProbes = (kind: 'preview' | 'deploy') =>
    planAffected({affectedPaths: [`${APPS_DIR}/example.com`], kind, targets: withDev}).map(
      (entry) => entry.probes,
    )

  expect(plannedProbes('deploy')).toEqual([probes, []])
  expect(plannedProbes('preview')).toEqual([[]])
})

test('probes revision.city production sign-in and the review webhook', () => {
  const deploy = planAffected({affectedPaths: [`${APPS_DIR}/revision.city`], kind: 'deploy'})
  const production = deploy.find((entry) => entry.worker === 'revision-city')

  expect(
    production?.probes.map((probe) => `${probe.method} ${probe.path} ${probe.status}`),
  ).toEqual(['GET /api/auth/github/config 200', 'POST /api/github/webhook 401'])
  expect(WEB_APP_TARGETS.filter((app) => app.probes.length > 0).map((app) => app.dir)).toEqual([
    'revision.city',
  ])
})

test('smokes the revision.city home page, the diff viewer and the inbox', () => {
  const revisionCity = WEB_APP_TARGETS.find((app) => app.dir === 'revision.city')

  expect(revisionCity?.smokeRoutes.split(',')).toEqual(['/', '/diffs', '/inbox'])
})

test('skips apps that opt out of the shared matrix for that kind', () => {
  // An app whose preview has its own lifecycle opts out of the shared matrix
  // for preview only, while still deploying through the matrix.
  const targets = [target({dir: 'onvibes.org', preview: 'none', deploy: 'matrix'})]

  expect(
    planAffected({affectedPaths: [`${APPS_DIR}/onvibes.org`], kind: 'preview', targets}),
  ).toEqual([])
  expect(
    planAffected({affectedPaths: [`${APPS_DIR}/onvibes.org`], kind: 'deploy', targets}),
  ).toEqual(targets.map((entry) => ({...entry, mode: ''})))
})

test('ignores affected packages that are not deployable apps', () => {
  // A packages/theme change reaches the matrix only through the consumers
  // turbo also marks affected -- never as a target of its own.
  const targets = [target({dir: 'djf.io'})]

  expect(
    planAffected({affectedPaths: ['workspaces/web-apps/packages/theme'], kind: 'deploy', targets}),
  ).toEqual([])
})

test('returns nothing when no app is affected', () => {
  expect(planAffected({affectedPaths: [], kind: 'deploy', targets: [target()]})).toEqual([])
})

test('plans every matrix app when no app is affected', () => {
  // A change to repo-root tooling affects no app in turbo's graph, but it can
  // change every build, so every app previews and deploys with it.
  const targets = [
    target({dir: 'djf.io'}),
    target({dir: 'onvibes.org', preview: 'none'}),
    target({dir: 'ravrun'}),
  ]

  const preview = planAffectedOrAll({affectedPaths: [], kind: 'preview', targets})
  expect(preview.all).toBe(true)
  expect(preview.apps.map((app) => app.dir)).toEqual(['djf.io', 'ravrun'])

  const deploy = planAffectedOrAll({affectedPaths: [], kind: 'deploy', targets})
  expect(deploy.all).toBe(true)
  expect(deploy.apps.map((app) => app.dir)).toEqual(['djf.io', 'onvibes.org', 'ravrun'])
})

test('plans only the affected app when one is affected', () => {
  const targets = [target({dir: 'djf.io'}), target({dir: 'ravrun'})]

  const {apps, all} = planAffectedOrAll({
    affectedPaths: [`${APPS_DIR}/djf.io`],
    kind: 'preview',
    targets,
  })
  expect(all).toBe(false)
  expect(apps.map((app) => app.dir)).toEqual(['djf.io'])
})

test('plans nothing when only an app outside the matrix is affected', () => {
  // f311x previews and deploys through its own workflow. A change to it is not
  // a tooling change, so it must not preview or deploy every other app.
  const targets = [target({dir: 'f311x', preview: 'none', deploy: 'none'}), target({dir: 'ravrun'})]

  for (const kind of ['preview', 'deploy'] as const) {
    expect(planAffectedOrAll({affectedPaths: [`${APPS_DIR}/f311x`], kind, targets})).toEqual({
      apps: [],
      all: false,
    })
  }
})

test('plans every matrix app when only a shared package is affected', () => {
  // A package that no app depends on reaches no app in turbo's graph, the same
  // as a repo-root tooling change.
  const targets = [target({dir: 'ravrun'})]

  const {apps, all} = planAffectedOrAll({
    affectedPaths: ['workspaces/web-apps/packages/theme'],
    kind: 'deploy',
    targets,
  })
  expect(all).toBe(true)
  expect(apps.map((app) => app.dir)).toEqual(['ravrun'])
})

test('every app keeps its dev worker shape when every app is planned', () => {
  // The registry's dev-mode apps still preview as their dev worker only, and
  // still deploy as both workers.
  const preview = planAffectedOrAll({affectedPaths: [], kind: 'preview'})
  expect(preview.apps.map((app) => app.worker)).toContain('revision-city-dev')
  expect(preview.apps.map((app) => app.worker)).not.toContain('revision-city')

  const deploy = planAffectedOrAll({affectedPaths: [], kind: 'deploy'})
  expect(deploy.apps.map((app) => app.worker)).toEqual(
    expect.arrayContaining(['revision-city', 'revision-city-dev']),
  )
})

test('parses turbo ls output past its version banner', () => {
  const stdout = [
    '• turbo 2.10.8',
    JSON.stringify({
      packageManager: 'bun',
      packages: {
        count: 2,
        items: [
          {name: 'a', path: `${APPS_DIR}/djf.io`},
          {name: 'b', path: 'workspaces/web-apps/packages/theme'},
        ],
      },
    }),
  ].join('\n')

  expect(parseAffectedPaths(stdout)).toEqual([
    `${APPS_DIR}/djf.io`,
    'workspaces/web-apps/packages/theme',
  ])
})

test('treats output with no JSON payload as nothing affected', () => {
  expect(parseAffectedPaths('• turbo 2.10.8\n')).toEqual([])
})

test('rejects the all-zero base a first push carries, keeps a real sha', () => {
  expect(isUsableScmBase('0000000000000000000000000000000000000000')).toBe(false)
  expect(isUsableScmBase('')).toBe(false)
  expect(isUsableScmBase(undefined)).toBe(false)
  expect(isUsableScmBase('d2cd0c3')).toBe(true)
})

test('every registered app directory exists in the workspace', async () => {
  // Guards the registry against an app being renamed or removed without its
  // entry following -- the failure this replaces used to be a silent no-deploy.
  for (const app of WEB_APP_TARGETS) {
    const packageJson = Bun.file(new URL(`../${APPS_DIR}/${app.dir}/package.json`, import.meta.url))
    expect(await packageJson.exists()).toBe(true)
  }
})

test('registry covers every app in the workspace', async () => {
  const {readdirSync} = await import('node:fs')
  const dirs = readdirSync(new URL(`../${APPS_DIR}`, import.meta.url), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)

  expect(dirs.toSorted()).toEqual(WEB_APP_TARGETS.map((app) => app.dir).toSorted())
})

test('the screenshot bot covers exactly the apps with screenshot baselines', async () => {
  const baselines = new Bun.Glob('**/*-snapshots/')
  const found = await Promise.all(
    WEB_APP_TARGETS.map(async (app) => {
      const cwd = new URL(`../${APPS_DIR}/${app.dir}`, import.meta.url).pathname
      const folders = await Array.fromAsync(baselines.scan({cwd, onlyFiles: false}))
      const has = folders.some((path) => !path.includes('node_modules'))
      return {dir: app.dir, snapshots: has ? 'matrix' : 'none'}
    }),
  )
  expect(found).toEqual(WEB_APP_TARGETS.map(({dir, snapshots}) => ({dir, snapshots})))
})

// The parts of an app's worker settings the registry must agree with.
interface WorkerSettings {
  readonly name: string
  readonly domains?: readonly unknown[]
  readonly env?: Readonly<Record<string, {readonly type: string; readonly id?: string}>>
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null

const isWorkerSettings = (value: unknown): value is WorkerSettings =>
  isRecord(value) && typeof value.name === 'string'

// The worker an app's cloudflare.config.ts resolves to in a mode, the way the
// build evaluates it. Undefined for an app without one (a wrangler app).
const configuredWorker = async (dir: string, mode: string): Promise<WorkerSettings | undefined> => {
  const file = new URL(`../${APPS_DIR}/${dir}/cloudflare.config.ts`, import.meta.url)
  if (!(await Bun.file(file).exists())) {
    return undefined
  }
  const module: unknown = await import(file.href)
  const config = isRecord(module) ? module.default : undefined
  const resolved: unknown = await (typeof config === 'function'
    ? config({mode, isPreview: false})
    : config)
  if (!isRecord(resolved) || !isWorkerSettings(resolved.worker)) {
    throw new Error(`${dir}/cloudflare.config.ts resolves to no worker in mode ${mode}`)
  }
  return resolved.worker
}

// The custom domains of an app's production worker, from whichever config the
// app deploys with.
const customDomains = async (app: WebAppTarget): Promise<string[]> => {
  if (app.cli === 'cf') {
    const worker = await configuredWorker(app.dir, 'production')
    return (worker?.domains ?? []).filter((domain) => typeof domain === 'string')
  }
  interface WranglerToml {
    readonly routes?: readonly {readonly pattern: string; readonly custom_domain?: boolean}[]
  }
  const file = Bun.file(new URL(`../${APPS_DIR}/${app.dir}/wrangler.toml`, import.meta.url))
  const config = (await file.exists()) ? (Bun.TOML.parse(await file.text()) as WranglerToml) : {}
  return (config.routes ?? []).filter((route) => route.custom_domain).map((route) => route.pattern)
}

const appFileExists = async (dir: string, name: string): Promise<boolean> =>
  Bun.file(new URL(`../${APPS_DIR}/${dir}/${name}`, import.meta.url)).exists()

test('every app keeps the config file of the CLI that deploys it', async () => {
  // `cf` reads cloudflare.config.ts and refuses a wrangler.toml beside it;
  // wrangler reads only wrangler.toml.
  const found = await Promise.all(
    WEB_APP_TARGETS.map(async (app) => ({
      dir: app.dir,
      cf: await appFileExists(app.dir, 'cloudflare.config.ts'),
      wrangler: await appFileExists(app.dir, 'wrangler.toml'),
    })),
  )
  expect(found).toEqual(
    WEB_APP_TARGETS.map((app) => ({
      dir: app.dir,
      cf: app.cli === 'cf',
      wrangler: app.cli === 'wrangler',
    })),
  )
})

test('registry names the worker that each mode of the app config builds', async () => {
  // The preview alias URL and the deploy target come from these names, so the
  // registry and the config must not drift apart.
  const cfApps = WEB_APP_TARGETS.filter((app) => app.cli === 'cf')
  const names = await Promise.all(
    cfApps.map(async (app) => ({
      dir: app.dir,
      production: (await configuredWorker(app.dir, 'production'))?.name,
      dev: app.devMode === '' ? '' : (await configuredWorker(app.dir, app.devMode))?.name,
    })),
  )
  expect(names).toEqual(
    cfApps.map((app) => ({
      dir: app.dir,
      production: app.worker,
      dev: app.devMode === '' ? '' : `${app.worker}-${app.devMode}`,
    })),
  )
})

test('registry names the D1 database of every app with migrations', async () => {
  // The deploy applies the migrations in drizzle/ to the entry's database. An
  // app that binds a D1 database without a registry entry would deploy with
  // its migrations unapplied, which is the gap this field closes.
  const cfApps = WEB_APP_TARGETS.filter((app) => app.cli === 'cf')
  const databases = await Promise.all(
    cfApps.map(async (app) => {
      const production = await configuredWorker(app.dir, 'production')
      const journal = new URL(
        `../${APPS_DIR}/${app.dir}/drizzle/meta/_journal.json`,
        import.meta.url,
      )
      return {
        dir: app.dir,
        ids: Object.values(production?.env ?? {})
          .filter((binding) => binding.type === 'd1')
          .map((binding) => binding.id),
        migrations: await Bun.file(journal).exists(),
      }
    }),
  )
  expect(databases).toEqual(
    cfApps.map((app) => ({
      dir: app.dir,
      ids: app.d1DatabaseId ? [app.d1DatabaseId] : [],
      migrations: app.d1DatabaseId !== '',
    })),
  )
})

test('registry names the production URL of every app with a custom domain', async () => {
  // The deploy smokes this URL. It must be the first custom domain in the
  // app's config, so a domain added or removed there is not forgotten.
  const expected = await Promise.all(
    WEB_APP_TARGETS.map(async (app) => {
      const [domain] = await customDomains(app)
      return {dir: app.dir, productionUrl: domain ? `https://${domain}` : ''}
    }),
  )
  expect(WEB_APP_TARGETS.map(({dir, productionUrl}) => ({dir, productionUrl}))).toEqual(expected)
})
