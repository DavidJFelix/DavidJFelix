import {DatabaseSync, type SQLInputValue} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {drizzle} from 'drizzle-orm/sqlite-proxy'
import {migrate} from 'drizzle-orm/sqlite-proxy/migrator'
import {expect, test} from 'vitest'
import {
  createMemoryReviewRunStore,
  createSqliteReviewRunStore,
  type FinishReviewRunParams,
  type ReviewRun,
  type ReviewRunStore,
  type StartReviewRunParams,
} from './review-run-store'

interface RecordedQuery {
  parameterCount: number
  rowCount: number
}

// D1 is SQLite, so the store runs the same SQL here as in the worker. The
// helper records the number of parameters and rows of each query.
async function createMigratedDatabase() {
  const sqlite = new DatabaseSync(':memory:')
  const queries: RecordedQuery[] = []
  const db = drizzle(async (sql, params: SQLInputValue[], method) => {
    const statement = sqlite.prepare(sql)
    if (method === 'run') {
      statement.run(...params)
      return {rows: []}
    }
    const rows = statement.all(...params).map((row) => Object.values(row))
    queries.push({parameterCount: params.length, rowCount: rows.length})
    return {rows}
  })
  const migrationsFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url))
  await migrate(
    db,
    async (migrationQueries) => {
      for (const query of migrationQueries) {
        sqlite.exec(query)
      }
    },
    {migrationsFolder},
  )
  queries.length = 0
  return {db, queries}
}

const stores: [string, () => Promise<ReviewRunStore>][] = [
  ['sqlite', async () => createSqliteReviewRunStore((await createMigratedDatabase()).db)],
  ['memory', async () => createMemoryReviewRunStore()],
]

const pullRequestKey = 'acme/repo#7'
const otherPullRequestKey = 'acme/repo#8'
const minutes = (count: number) => new Date(Date.UTC(2026, 11, 8, 10, count))

const startParams = (changes: Partial<StartReviewRunParams> = {}): StartReviewRunParams => ({
  runId: 'run-1',
  pullRequestKey,
  headSha: 'a'.repeat(40),
  checkRunId: 31,
  startedAt: minutes(0),
  ...changes,
})

const finishParams = (changes: Partial<FinishReviewRunParams> = {}): FinishReviewRunParams => ({
  runId: 'run-1',
  status: 'passed',
  reportedFindingCount: 0,
  finishedAt: minutes(5),
  ...changes,
})

const inProgress = (changes: Partial<StartReviewRunParams> = {}): ReviewRun => ({
  ...startParams(changes),
  status: 'in-progress',
  reportedFindingCount: 0,
})

const latestRun = async (store: ReviewRunStore) =>
  (await store.listLatest([pullRequestKey])).get(pullRequestKey)

test.each(stores)(
  'the %s store starts a run in progress, and a second start of the run changes nothing',
  async (_name, create) => {
    const store = await create()

    await store.start(startParams())
    await store.start(startParams({headSha: 'b'.repeat(40), startedAt: minutes(1)}))

    expect(await store.listLatest([pullRequestKey])).toEqual(
      new Map([[pullRequestKey, inProgress()]]),
    )
  },
)

test.each(stores)(
  'the %s store finishes a run with its status and findings',
  async (_name, create) => {
    const store = await create()
    await store.start(startParams())

    await store.finish(
      finishParams({status: 'failed', reportedFindingCount: 2, highestReportedSeverity: 'high'}),
    )

    expect(await latestRun(store)).toEqual({
      ...inProgress(),
      status: 'failed',
      reportedFindingCount: 2,
      highestReportedSeverity: 'high',
      finishedAt: minutes(5),
    })
  },
)

test.each(stores)(
  'the %s store finishes a run with no findings and no severity',
  async (_name, create) => {
    const store = await create()
    await store.start(startParams())
    await store.finish(finishParams({reportedFindingCount: 1, highestReportedSeverity: 'high'}))

    await store.finish(finishParams())

    const latest = await latestRun(store)
    expect(latest).toEqual({...inProgress(), status: 'passed', finishedAt: minutes(5)})
    expect(latest).not.toHaveProperty('highestReportedSeverity')
  },
)

test.each(stores)('the %s store does not add a run on a finish', async (_name, create) => {
  const store = await create()

  await store.finish(finishParams())

  expect(await latestRun(store)).toBeUndefined()
})

test.each(stores)(
  'the %s store sets the status of the run that owns a check run, and of no other run',
  async (_name, create) => {
    const store = await create()
    const otherRun = {runId: 'run-2', pullRequestKey: otherPullRequestKey, checkRunId: 32}
    await store.start(startParams())
    await store.start(startParams(otherRun))

    await store.setStatusByCheckRunId({checkRunId: 31, status: 'dismissed'})
    await store.setStatusByCheckRunId({checkRunId: 99, status: 'resolved'})

    expect(await store.listLatest([pullRequestKey, otherPullRequestKey])).toEqual(
      new Map([
        [pullRequestKey, {...inProgress(), status: 'dismissed'}],
        [otherPullRequestKey, inProgress(otherRun)],
      ]),
    )
  },
)

test.each(stores)(
  'the %s store lists the latest run of each pull request',
  async (_name, create) => {
    const store = await create()
    await store.start(startParams({runId: 'run-1', startedAt: minutes(0)}))
    await store.start(startParams({runId: 'run-3', startedAt: minutes(20), checkRunId: 33}))
    await store.start(startParams({runId: 'run-2', startedAt: minutes(10), checkRunId: 32}))
    await store.start(
      startParams({runId: 'run-4', pullRequestKey: otherPullRequestKey, checkRunId: 34}),
    )

    const latest = await store.listLatest([pullRequestKey, otherPullRequestKey])

    expect(new Map([...latest].map(([key, run]) => [key, run.runId]))).toEqual(
      new Map([
        [pullRequestKey, 'run-3'],
        [otherPullRequestKey, 'run-4'],
      ]),
    )
  },
)

test.each(stores)(
  'the %s store lists a run in progress when it is the latest run',
  async (_name, create) => {
    const store = await create()
    const laterRun = {runId: 'run-2', startedAt: minutes(10), checkRunId: 32}
    await store.start(startParams())
    await store.finish(finishParams())
    await store.start(startParams(laterRun))

    expect(await latestRun(store)).toEqual(inProgress(laterRun))
  },
)

test.each(stores)(
  'the %s store skips a superseded run and lists the run before it',
  async (_name, create) => {
    const store = await create()
    await store.start(startParams())
    await store.start(startParams({runId: 'run-2', startedAt: minutes(10), checkRunId: 32}))
    await store.finish(finishParams({runId: 'run-2', status: 'superseded'}))

    expect((await latestRun(store))?.runId).toBe('run-1')
  },
)

test.each(stores)(
  'the %s store lists no entry for a pull request with no run or only superseded runs',
  async (_name, create) => {
    const store = await create()
    await store.start(startParams())
    await store.finish(finishParams({status: 'superseded'}))

    expect(await store.listLatest([pullRequestKey, otherPullRequestKey])).toEqual(new Map())
    expect(await store.listLatest([])).toEqual(new Map())
  },
)

test('the sqlite store reads one row for each pull request, not each run', async () => {
  const {db, queries} = await createMigratedDatabase()
  const store = createSqliteReviewRunStore(db)
  await Promise.all(
    [minutes(0), minutes(10), minutes(20)].map((startedAt, index) =>
      store.start(startParams({runId: `run-${index}`, startedAt, checkRunId: index})),
    ),
  )

  await store.listLatest([pullRequestKey])

  expect(queries).toEqual([{parameterCount: expect.any(Number), rowCount: 1}])
})

test('the sqlite store splits a long key list so that each query stays in the D1 parameter limit', async () => {
  const {db, queries} = await createMigratedDatabase()
  const store = createSqliteReviewRunStore(db)
  const keys = Array.from({length: 250}, (_, index) => `acme/repo#${index}`)
  await Promise.all(
    keys.map((key, index) =>
      store.start(startParams({runId: `run-${index}`, pullRequestKey: key, checkRunId: index})),
    ),
  )

  const latest = await store.listLatest(keys)

  expect(new Set(latest.keys())).toEqual(new Set(keys))
  expect(latest.get('acme/repo#249')?.runId).toBe('run-249')
  // 250 keys need at least 3 queries of 100 parameters.
  expect(queries).toHaveLength(3)
  expect(Math.max(...queries.map(({parameterCount}) => parameterCount))).toBeLessThanOrEqual(100)
})
