import {expect, test, vi} from 'vitest'
import {
  type Accounts,
  endAccountSession,
  readAccountSession,
  readAccounts,
  SESSION_LIFETIME_MS,
  startAccountSession,
} from './account-session'
import {createMemoryAccountStore, type GitHubUser} from './account-store'
import {hashSessionId} from './session-id'

const keyOf = (fill: number) => btoa(String.fromCodePoint(...new Uint8Array(32).fill(fill)))
const KEY_ONE = `1:${keyOf(1)}`
const KEY_TWO = `2:${keyOf(2)}`
const TOKEN = 'synthetic-access-token'
const host = 'revision.city'
const now = new Date(Date.UTC(2026, 11, 18))
const later = (ms: number) => new Date(now.getTime() + ms)
const author: GitHubUser = {githubUserId: 1, login: 'author', avatarUrl: 'https://a.example/1'}

async function createAccounts(tokenKeys = KEY_ONE): Promise<Accounts> {
  const accounts = await readAccounts({store: createMemoryAccountStore(), tokenKeys})
  if (accounts === undefined) {
    throw new Error('The test keys are refused.')
  }
  return accounts
}

const signIn = (accounts: Accounts, accessTokenExpiresAt?: Date) =>
  startAccountSession({
    accounts,
    githubUser: author,
    grant: {accessToken: TOKEN, accessTokenExpiresAt},
    host,
    now,
  })

test('has no accounts without a store', async () => {
  expect(await readAccounts({store: undefined, tokenKeys: KEY_ONE})).toBeUndefined()
})

test('has no accounts with a key secret it cannot use, and logs the problem without the secret', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)

  expect(
    await readAccounts({store: createMemoryAccountStore(), tokenKeys: `${KEY_ONE},1:${keyOf(9)}`}),
  ).toBeUndefined()
  expect(await readAccounts({store: createMemoryAccountStore(), tokenKeys: undefined})).toBe(
    undefined,
  )
  expect(error.mock.calls).toEqual([
    [{event: 'account keys unusable', problem: 'duplicate-version'}],
    [{event: 'account keys unusable', problem: 'empty'}],
  ])
})

test('reads the signed-in user and the token from the session of a sign-in', async () => {
  const accounts = await createAccounts()

  const sessionId = await signIn(accounts)

  expect(await readAccountSession({accounts, sessionId, host, now})).toEqual({
    userId: expect.any(String),
    login: 'author',
    avatarUrl: 'https://a.example/1',
    accessToken: TOKEN,
  })
})

test('stores the token encrypted and the session id only as its hash', async () => {
  const accounts = await createAccounts()
  const readStored = vi.spyOn(accounts.store, 'readSession')

  const sessionId = await signIn(accounts)
  await readAccountSession({accounts, sessionId, host, now})
  const stored = await readStored.mock.results[0]?.value

  expect(readStored).toHaveBeenCalledWith({
    sessionIdHash: await hashSessionId(sessionId),
    host,
    now,
  })
  expect(await hashSessionId(sessionId)).not.toBe(sessionId)
  expect(stored.connection.accessTokenCiphertext).not.toContain(TOKEN)
  expect(stored.connection.refreshTokenCiphertext).toBeNull()
})

test('reads an unknown session id as signed out', async () => {
  const accounts = await createAccounts()
  await signIn(accounts)

  expect(
    await readAccountSession({accounts, sessionId: 'unknown-session-id', host, now}),
  ).toBeUndefined()
})

test('ends the session after its lifetime', async () => {
  const accounts = await createAccounts()
  const sessionId = await signIn(accounts)
  const readAt = (at: Date) => readAccountSession({accounts, sessionId, host, now: at})

  expect(await readAt(later(SESSION_LIFETIME_MS - 1))).toBeDefined()
  expect(await readAt(later(SESSION_LIFETIME_MS))).toBeUndefined()
})

test('reads a session with an expired GitHub token as signed out', async () => {
  const accounts = await createAccounts()
  const sessionId = await signIn(accounts, later(1000))
  const readAt = (at: Date) => readAccountSession({accounts, sessionId, host, now: at})

  expect(await readAt(later(999))).toBeDefined()
  expect(await readAt(later(1000))).toBeUndefined()
})

test('reads a token of a removed key version as signed out, and logs the version without the token', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const accounts = await createAccounts()
  const sessionId = await signIn(accounts)
  const rotated = {...accounts, keyring: (await createAccounts(KEY_TWO)).keyring}

  expect(await readAccountSession({accounts: rotated, sessionId, host, now})).toBeUndefined()
  expect(error.mock.calls).toEqual([
    [{event: 'account token unreadable', userId: expect.any(String), keyVersion: 1}],
  ])
})

test('reads a token of an older key version that the keys still list', async () => {
  const accounts = await createAccounts()
  const sessionId = await signIn(accounts)
  const rotated = {...accounts, keyring: (await createAccounts(`${KEY_ONE},${KEY_TWO}`)).keyring}

  expect(await readAccountSession({accounts: rotated, sessionId, host, now})).toMatchObject({
    accessToken: TOKEN,
  })
})

test('ends one session and keeps the other session of the user', async () => {
  const accounts = await createAccounts()
  const ended = await signIn(accounts)
  const kept = await signIn(accounts)

  await endAccountSession({accounts, sessionId: ended, now})

  expect(await readAccountSession({accounts, sessionId: ended, host, now})).toBeUndefined()
  expect(await readAccountSession({accounts, sessionId: kept, host, now})).toBeDefined()
})
