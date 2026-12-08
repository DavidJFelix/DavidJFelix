import {sql} from 'drizzle-orm'
import {index, integer, sqliteTable, text} from 'drizzle-orm/sqlite-core'
import type {CheckRunState} from '../state/check-run-store'
import type {Severity} from './findings'

export const chunkReviews = sqliteTable('chunk_reviews', {
  key: text('key').primaryKey(),
  // The column stores JSON as plain text, not in drizzle's JSON mode. The store
  // parses it, so a row that does not parse is a miss, not an error.
  result: text('result').notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
})

// One row while a run edits the summary comment of a pull request, so that two
// runs do not edit it at the same time.
export const summaryCommentLocks = sqliteTable('summary_comment_locks', {
  pullRequest: text('pull_request').primaryKey(),
  holder: text('holder').notNull(),
  // Seconds since the Unix epoch, from the database clock. After this time
  // another run can take the lock, also when the holder did not release it.
  expiresAt: integer('expires_at').notNull(),
})

// One row for each review run that created a check run.
export const reviewRuns = sqliteTable(
  'review_runs',
  {
    runId: text('run_id').primaryKey(),
    pullRequestKey: text('pull_request_key').notNull(),
    headSha: text('head_sha').notNull(),
    checkRunId: integer('check_run_id').notNull(),
    status: text('status').$type<CheckRunState['status']>().notNull(),
    reportedFindingCount: integer('reported_finding_count').notNull(),
    highestReportedSeverity: text('highest_reported_severity').$type<Severity>(),
    startedAt: integer('started_at', {mode: 'timestamp_ms'}).notNull(),
    finishedAt: integer('finished_at', {mode: 'timestamp_ms'}),
  },
  (table) => [
    index('review_runs_pull_request_key_started_at_idx').on(table.pullRequestKey, table.startedAt),
  ],
)
