import {DatabaseSync, type SQLInputValue} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {drizzle} from 'drizzle-orm/sqlite-proxy'
import {migrate} from 'drizzle-orm/sqlite-proxy/migrator'

interface RecordedQuery {
  parameterCount: number
  rowCount: number
}

// D1 is SQLite, so a store test runs the same SQL here as in the worker. `queries`
// records each query that returns rows.
export async function createMigratedDatabase() {
  const sqlite = new DatabaseSync(':memory:')
  const queries: RecordedQuery[] = []
  const db = drizzle(async (sql, params: SQLInputValue[], method) => {
    const statement = sqlite.prepare(sql)
    if (method === 'run') {
      statement.run(...params)
      return {rows: []}
    }
    // Rows as objects lose a column when a join reads two columns with the same name.
    statement.setReturnArrays(true)
    const rows = statement.all(...params)
    queries.push({parameterCount: params.length, rowCount: rows.length})
    return {rows}
  })
  const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url))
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
