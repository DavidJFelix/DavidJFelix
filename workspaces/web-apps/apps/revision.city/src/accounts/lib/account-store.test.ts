import {expect, test} from 'vitest'
import {createMigratedDatabase} from '@/lib/test-database'
import {
  type AccountStore,
  createMemoryAccountStore,
  createSqliteAccountStore,
  type GitHubTokens,
  type GitHubUser,
} from './account-store'
import {githubConnections} from './schema'

const stores: [string, () => Promise<AccountStore>][] = [
  ['sqlite', async () => createSqliteAccountStore((await createMigratedDatabase()).db)],
  ['memory', async () => createMemoryAccountStore()],
]

const host = 'revision.city'
const days = (count: number) => new Date(Date.UTC(2026, 11, 17 + count))
const author: GitHubUser = {githubUserId: 1, login: 'author', avatarUrl: 'https://a.example/1'}
const reviewer: GitHubUser = {githubUserId: 2, login: 'reviewer', avatarUrl: 'https://a.example/2'}

const tokens = (accessTokenCiphertext: string): GitHubTokens => ({
  accessTokenCiphertext,
  accessTokenExpiresAt: null,
  refreshTokenCiphertext: null,
  refreshTokenExpiresAt: null,
  keyVersion: 1,
})

const expiringTokens: GitHubTokens = {
  accessTokenCiphertext: 'access-expiring',
  accessTokenExpiresAt: days(1),
  refreshTokenCiphertext: 'refresh-expiring',
  refreshTokenExpiresAt: days(180),
  keyVersion: 2,
}

interface SignInParams {
  githubUser: GitHubUser
  sessionIdHash: string
  signedInTokens?: GitHubTokens
  signedInAt?: Date
}

async function signIn(
  store: AccountStore,
  {
    githubUser,
    sessionIdHash,
    signedInTokens = tokens('access-1'),
    signedInAt = days(0),
  }: SignInParams,
) {
  const user = await store.saveUser({...githubUser, signedInAt})
  await store.saveSignIn({
    userId: user.id,
    tokens: signedInTokens,
    sessionIdHash,
    host,
    sessionExpiresAt: days(180),
    signedInAt,
  })
  return user
}

const readSession = (store: AccountStore, sessionIdHash: string) =>
  store.readSession({sessionIdHash, host, now: days(1)})

test.each(stores)(
  'the %s store saves a first sign-in and reads it from the session',
  async (_name, create) => {
    const store = await create()

    const user = await signIn(store, {
      githubUser: author,
      sessionIdHash: 'hash-1',
      signedInTokens: expiringTokens,
    })

    expect(user).toEqual({
      ...author,
      id: expect.stringMatching(/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/u),
      createdAt: days(0),
      updatedAt: days(0),
    })
    expect(await readSession(store, 'hash-1')).toEqual({
      user,
      connection: {...expiringTokens, userId: user.id, updatedAt: days(0)},
    })
  },
)

test.each(stores)(
  'the %s store keeps the user id on a second sign-in with a new login and replaces the connection',
  async (_name, create) => {
    const store = await create()
    const renamed = {...author, login: 'author-2', avatarUrl: 'https://a.example/3'}
    const first = await signIn(store, {
      githubUser: author,
      sessionIdHash: 'hash-1',
      signedInTokens: expiringTokens,
    })

    const second = await signIn(store, {
      githubUser: renamed,
      sessionIdHash: 'hash-2',
      signedInTokens: tokens('access-2'),
      signedInAt: days(1),
    })

    expect(second).toEqual({...first, ...renamed, updatedAt: days(1)})
    expect(await readSession(store, 'hash-1')).toEqual({
      user: second,
      connection: {...tokens('access-2'), userId: first.id, updatedAt: days(1)},
    })
  },
)

test.each(stores)(
  'the %s store makes one user for two first sign-ins at the same time',
  async (_name, create) => {
    const store = await create()

    const [first, second] = await Promise.all([
      signIn(store, {githubUser: author, sessionIdHash: 'hash-1'}),
      signIn(store, {githubUser: author, sessionIdHash: 'hash-2'}),
    ])

    expect(second.id).toBe(first.id)
    expect((await readSession(store, 'hash-2'))?.user.id).toBe(first.id)
  },
)

test.each(stores)(
  'the %s store never reads the connection of one user from the session of another',
  async (_name, create) => {
    const store = await create()
    const authorUser = await signIn(store, {githubUser: author, sessionIdHash: 'hash-1'})
    const reviewerUser = await signIn(store, {
      githubUser: reviewer,
      sessionIdHash: 'hash-2',
      signedInTokens: tokens('access-2'),
    })

    expect((await readSession(store, 'hash-1'))?.connection).toEqual({
      ...tokens('access-1'),
      userId: authorUser.id,
      updatedAt: days(0),
    })
    expect((await readSession(store, 'hash-2'))?.connection).toEqual({
      ...tokens('access-2'),
      userId: reviewerUser.id,
      updatedAt: days(0),
    })
  },
)

test.each(stores)(
  'the %s store reads an unknown session, a session of another host and a session at its expiry time as nothing',
  async (_name, create) => {
    const store = await create()
    await signIn(store, {githubUser: author, sessionIdHash: 'hash-1'})

    expect(await readSession(store, 'hash-1')).toBeDefined()
    expect(await readSession(store, 'hash-unknown')).toBeUndefined()
    expect(
      await store.readSession({sessionIdHash: 'hash-1', host: 'preview.example', now: days(1)}),
    ).toBeUndefined()
    expect(await store.readSession({sessionIdHash: 'hash-1', host, now: days(180)})).toBeUndefined()
  },
)

test.each(stores)(
  'the %s store revokes one session and keeps the other session of the user',
  async (_name, create) => {
    const store = await create()
    await signIn(store, {githubUser: author, sessionIdHash: 'hash-1'})
    await signIn(store, {githubUser: author, sessionIdHash: 'hash-2'})

    await store.revokeSession({sessionIdHash: 'hash-1', revokedAt: days(1)})
    await store.revokeSession({sessionIdHash: 'hash-1', revokedAt: days(2)})
    await store.revokeSession({sessionIdHash: 'hash-unknown', revokedAt: days(1)})

    expect(await readSession(store, 'hash-1')).toBeUndefined()
    expect(await readSession(store, 'hash-2')).toBeDefined()
  },
)

test.each(stores)(
  'the %s store disconnects a user: every session ends, also after a new sign-in, and other users stay',
  async (_name, create) => {
    const store = await create()
    const user = await signIn(store, {githubUser: author, sessionIdHash: 'hash-1'})
    await signIn(store, {githubUser: author, sessionIdHash: 'hash-2'})
    await signIn(store, {githubUser: reviewer, sessionIdHash: 'hash-3'})

    await store.disconnectUser({userId: user.id, disconnectedAt: days(1)})
    await signIn(store, {githubUser: author, sessionIdHash: 'hash-4'})

    expect(await readSession(store, 'hash-1')).toBeUndefined()
    expect(await readSession(store, 'hash-2')).toBeUndefined()
    expect(await readSession(store, 'hash-3')).toBeDefined()
    expect(await readSession(store, 'hash-4')).toBeDefined()
  },
)

test('the sqlite store deletes the GitHub connection of a disconnected user', async () => {
  const {db} = await createMigratedDatabase()
  const store = createSqliteAccountStore(db)
  const user = await signIn(store, {githubUser: author, sessionIdHash: 'hash-1'})
  await signIn(store, {githubUser: reviewer, sessionIdHash: 'hash-2'})

  await store.disconnectUser({userId: user.id, disconnectedAt: days(1)})

  const connections = await db.select({userId: githubConnections.userId}).from(githubConnections)
  expect(connections).toHaveLength(1)
  expect(connections[0]?.userId).not.toBe(user.id)
})

test('the sqlite store reads a session in one query', async () => {
  const {db, queries} = await createMigratedDatabase()
  const store = createSqliteAccountStore(db)
  await signIn(store, {githubUser: author, sessionIdHash: 'hash-1'})
  queries.length = 0

  await readSession(store, 'hash-1')

  expect(queries).toEqual([{parameterCount: expect.any(Number), rowCount: 1}])
})
