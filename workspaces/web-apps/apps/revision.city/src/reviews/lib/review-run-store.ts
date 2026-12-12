import {and, eq, getTableColumns, inArray, ne, sql} from 'drizzle-orm'
import type {BaseSQLiteDatabase} from 'drizzle-orm/sqlite-core'
import type {CheckRunOutcome, CheckRunState} from '../state/check-run-store'
import type {Severity} from './findings'
import {reviewRuns} from './schema'

export type ReviewRunStatus = CheckRunState['status']

export interface ReviewRun {
  runId: string
  pullRequestKey: string
  headSha: string
  checkRunId: number
  status: ReviewRunStatus
  reportedFindingCount: number
  highestReportedSeverity?: Severity
  startedAt: Date
  finishedAt?: Date
}

export interface StartReviewRunParams {
  runId: string
  pullRequestKey: string
  headSha: string
  checkRunId: number
  startedAt: Date
}

export interface FinishReviewRunParams {
  runId: string
  status: CheckRunOutcome
  reportedFindingCount: number
  highestReportedSeverity?: Severity
  finishedAt: Date
}

export interface SetReviewRunStatusParams {
  checkRunId: number
  status: ReviewRunStatus
}

// GitHub keeps the state of a review on the check run. This store keeps a copy
// that a query can read.
export interface ReviewRunStore {
  // A second start of the same run changes nothing, so a retried step can
  // start the run again.
  start: (params: StartReviewRunParams) => Promise<void>
  finish: (params: FinishReviewRunParams) => Promise<void>
  // Sets the status of the run that owns the check run. Does nothing when no
  // run owns it.
  setStatusByCheckRunId: (params: SetReviewRunStatusParams) => Promise<void>
  // The latest run of each pull request that is not superseded. A pull request
  // with no such run has no entry.
  listLatest: (pullRequestKeys: readonly string[]) => Promise<Map<string, ReviewRun>>
}

// D1 binds at most 100 parameters to one query, and the latest-run query binds
// 2 parameters in addition to the keys.
// https://developers.cloudflare.com/d1/platform/limits/
const KEYS_PER_QUERY = 98

type ReviewRunRow = typeof reviewRuns.$inferSelect

export function createSqliteReviewRunStore(
  db: BaseSQLiteDatabase<'async', unknown>,
): ReviewRunStore {
  const listLatestRows = async (pullRequestKeys: readonly string[]) => {
    const ranked = db.$with('ranked').as(
      db
        .select({
          runId: reviewRuns.runId,
          rank: sql<number>`row_number() over (partition by ${reviewRuns.pullRequestKey} order by ${reviewRuns.startedAt} desc)`.as(
            'rank',
          ),
        })
        .from(reviewRuns)
        .where(
          and(
            inArray(reviewRuns.pullRequestKey, [...pullRequestKeys]),
            ne(reviewRuns.status, 'superseded'),
          ),
        ),
    )
    return db
      .with(ranked)
      .select(getTableColumns(reviewRuns))
      .from(reviewRuns)
      .innerJoin(ranked, eq(ranked.runId, reviewRuns.runId))
      .where(eq(ranked.rank, 1))
  }
  return {
    start: async (params) => {
      await db
        .insert(reviewRuns)
        .values({...params, status: 'in-progress', reportedFindingCount: 0})
        .onConflictDoNothing({target: reviewRuns.runId})
    },
    finish: async ({runId, status, reportedFindingCount, highestReportedSeverity, finishedAt}) => {
      await db
        .update(reviewRuns)
        .set({
          status,
          reportedFindingCount,
          highestReportedSeverity: highestReportedSeverity ?? null,
          finishedAt,
        })
        .where(eq(reviewRuns.runId, runId))
    },
    setStatusByCheckRunId: async ({checkRunId, status}) => {
      await db.update(reviewRuns).set({status}).where(eq(reviewRuns.checkRunId, checkRunId))
    },
    listLatest: async (pullRequestKeys) => {
      const keyGroups = Array.from(
        {length: Math.ceil(pullRequestKeys.length / KEYS_PER_QUERY)},
        (_, index) => pullRequestKeys.slice(index * KEYS_PER_QUERY, (index + 1) * KEYS_PER_QUERY),
      )
      const rows = (await Promise.all(keyGroups.map((keys) => listLatestRows(keys)))).flat()
      return new Map(rows.map((row) => [row.pullRequestKey, reviewRunFromRow(row)] as const))
    },
  }
}

function reviewRunFromRow({highestReportedSeverity, finishedAt, ...row}: ReviewRunRow): ReviewRun {
  return {
    ...row,
    ...(highestReportedSeverity === null ? {} : {highestReportedSeverity}),
    ...(finishedAt === null ? {} : {finishedAt}),
  }
}

// A test can read each run from `runs`, also a superseded run that
// `listLatest` leaves out.
export function createMemoryReviewRunStore(
  runs: Map<string, ReviewRun> = new Map(),
): ReviewRunStore {
  return {
    start: async (params) => {
      if (!runs.has(params.runId)) {
        runs.set(params.runId, {...params, status: 'in-progress', reportedFindingCount: 0})
      }
    },
    finish: async ({runId, highestReportedSeverity, ...result}) => {
      const run = runs.get(runId)
      if (run !== undefined) {
        const {highestReportedSeverity: _earlierSeverity, ...earlier} = run
        runs.set(runId, {
          ...earlier,
          ...result,
          ...(highestReportedSeverity === undefined ? {} : {highestReportedSeverity}),
        })
      }
    },
    setStatusByCheckRunId: async ({checkRunId, status}) => {
      for (const run of runs.values()) {
        if (run.checkRunId === checkRunId) {
          runs.set(run.runId, {...run, status})
        }
      }
    },
    listLatest: async (pullRequestKeys) => {
      const latest = new Map<string, ReviewRun>()
      const candidates = [...runs.values()].filter(
        (run) => pullRequestKeys.includes(run.pullRequestKey) && run.status !== 'superseded',
      )
      for (const run of candidates) {
        const current = latest.get(run.pullRequestKey)
        if (current === undefined || run.startedAt > current.startedAt) {
          latest.set(run.pullRequestKey, run)
        }
      }
      return latest
    },
  }
}
