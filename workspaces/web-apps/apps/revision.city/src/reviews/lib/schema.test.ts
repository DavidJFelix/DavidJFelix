import {getTableConfig} from 'drizzle-orm/sqlite-core'
import {expect, test} from 'vitest'
import {reviewRuns} from './schema'

test('the review_runs table has an index on the pull request key and the start time', () => {
  const [index] = getTableConfig(reviewRuns).indexes

  expect(index.config.columns).toEqual([reviewRuns.pullRequestKey, reviewRuns.startedAt])
})
