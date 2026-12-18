import {getTableConfig} from 'drizzle-orm/sqlite-core'
import {expect, test} from 'vitest'
import {githubConnections, sessions, users} from './schema'

test('the sessions table has an index on the user id and an index on the expiry time', () => {
  const {indexes} = getTableConfig(sessions)

  expect(indexes.map((index) => index.config.columns)).toEqual([
    [sessions.userId],
    [sessions.expiresAt],
  ])
})

test.each([
  ['sessions', sessions],
  ['github_connections', githubConnections],
])('the user id of the %s table references the users table', (_name, table) => {
  const [foreignKey] = getTableConfig(table).foreignKeys

  expect(foreignKey.reference()).toMatchObject({
    columns: [table.userId],
    foreignColumns: [users.id],
  })
})
