import {index, integer, sqliteTable, text} from 'drizzle-orm/sqlite-core'

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  githubUserId: integer('github_user_id').notNull().unique(),
  login: text('login').notNull(),
  avatarUrl: text('avatar_url').notNull(),
  createdAt: integer('created_at', {mode: 'timestamp_ms'}).notNull(),
  updatedAt: integer('updated_at', {mode: 'timestamp_ms'}).notNull(),
})

export const sessions = sqliteTable(
  'sessions',
  {
    idHash: text('id_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    host: text('host').notNull(),
    createdAt: integer('created_at', {mode: 'timestamp_ms'}).notNull(),
    expiresAt: integer('expires_at', {mode: 'timestamp_ms'}).notNull(),
    revokedAt: integer('revoked_at', {mode: 'timestamp_ms'}),
  },
  (table) => [
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
)

export const githubConnections = sqliteTable('github_connections', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id),
  accessTokenCiphertext: text('access_token_ciphertext').notNull(),
  accessTokenExpiresAt: integer('access_token_expires_at', {mode: 'timestamp_ms'}),
  refreshTokenCiphertext: text('refresh_token_ciphertext'),
  refreshTokenExpiresAt: integer('refresh_token_expires_at', {mode: 'timestamp_ms'}),
  keyVersion: integer('key_version').notNull(),
  updatedAt: integer('updated_at', {mode: 'timestamp_ms'}).notNull(),
})
