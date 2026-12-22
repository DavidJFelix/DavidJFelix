import {isNullish} from '@/diffs/lib/nullish'
import type {AccountStore, GitHubUser} from './account-store'
import {createSessionId, hashSessionId} from './session-id'
import {decryptToken, encryptToken, parseTokenKeyring, type TokenKeyring} from './token-cipher'

export const SESSION_LIFETIME_MS = 180 * 24 * 60 * 60 * 1000

export interface Accounts {
  store: AccountStore
  keyring: TokenKeyring
}

export interface ReadAccountsParams {
  store: AccountStore | undefined
  tokenKeys: string | undefined
}

// Without the database or a usable key secret, every visitor is signed out.
export async function readAccounts({
  store,
  tokenKeys,
}: ReadAccountsParams): Promise<Accounts | undefined> {
  if (isNullish(store)) {
    return undefined
  }
  const parsed = await parseTokenKeyring(tokenKeys)
  if (!parsed.isValid) {
    console.error({event: 'account keys unusable', problem: parsed.problem})
    return undefined
  }
  return {store, keyring: parsed.keyring}
}

export interface GitHubGrant {
  accessToken: string
  accessTokenExpiresAt: Date | undefined
}

export interface StartAccountSessionParams {
  accounts: Accounts
  githubUser: GitHubUser
  grant: GitHubGrant
  host: string
  now: Date
}

// Returns the session id for the cookie. The database keeps only its hash.
export async function startAccountSession({
  accounts: {store, keyring},
  githubUser,
  grant,
  host,
  now,
}: StartAccountSessionParams): Promise<string> {
  const user = await store.saveUser({...githubUser, signedInAt: now})
  const accessToken = await encryptToken({
    keyring,
    token: grant.accessToken,
    userId: user.id,
    field: 'accessToken',
  })
  const sessionId = createSessionId()
  await store.saveSignIn({
    userId: user.id,
    tokens: {
      accessTokenCiphertext: accessToken.ciphertext,
      accessTokenExpiresAt: grant.accessTokenExpiresAt ?? null,
      refreshTokenCiphertext: null,
      refreshTokenExpiresAt: null,
      keyVersion: accessToken.keyVersion,
    },
    sessionIdHash: await hashSessionId(sessionId),
    host,
    sessionExpiresAt: new Date(now.getTime() + SESSION_LIFETIME_MS),
    signedInAt: now,
  })
  return sessionId
}

export interface AccountSession {
  userId: string
  login: string
  avatarUrl: string
  accessToken: string
}

export interface ReadAccountSessionParams {
  accounts: Accounts
  sessionId: string
  host: string
  now: Date
}

export async function readAccountSession({
  accounts: {store, keyring},
  sessionId,
  host,
  now,
}: ReadAccountSessionParams): Promise<AccountSession | undefined> {
  const account = await store.readSession({
    sessionIdHash: await hashSessionId(sessionId),
    host,
    now,
  })
  if (isNullish(account)) {
    return undefined
  }
  const {user, connection} = account
  if (!isNullish(connection.accessTokenExpiresAt) && connection.accessTokenExpiresAt <= now) {
    return undefined
  }
  const accessToken = await decryptToken({
    keyring,
    ciphertext: connection.accessTokenCiphertext,
    keyVersion: connection.keyVersion,
    userId: user.id,
    field: 'accessToken',
  })
  if (!accessToken.isReadable) {
    console.error({
      event: 'account token unreadable',
      userId: user.id,
      keyVersion: connection.keyVersion,
    })
    return undefined
  }
  return {
    userId: user.id,
    login: user.login,
    avatarUrl: user.avatarUrl,
    accessToken: accessToken.token,
  }
}

export interface EndAccountSessionParams {
  accounts: Accounts
  sessionId: string
  now: Date
}

export async function endAccountSession({
  accounts: {store},
  sessionId,
  now,
}: EndAccountSessionParams): Promise<void> {
  await store.revokeSession({sessionIdHash: await hashSessionId(sessionId), revokedAt: now})
}

export interface EndUserSessionsParams {
  accounts: Accounts
  sessionId: string
  host: string
  now: Date
}

// Reads the session row and not the token, so an expired or unreadable token
// does not stop the sign-out.
export async function endUserSessions({
  accounts: {store},
  sessionId,
  host,
  now,
}: EndUserSessionsParams): Promise<void> {
  const account = await store.readSession({
    sessionIdHash: await hashSessionId(sessionId),
    host,
    now,
  })
  if (isNullish(account)) {
    return
  }
  await store.revokeUserSessions({userId: account.user.id, revokedAt: now})
}
