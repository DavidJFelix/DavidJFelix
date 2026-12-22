import {type Accounts, readAccounts, startAccountSession} from '@/accounts/lib/account-session'
import {createMemoryAccountStore} from '@/accounts/lib/account-store'
import {SESSION_COOKIE_NAME} from './github-auth'

// The cookie that held the GitHub token before the account database.
export const OLD_SESSION_COOKIE = `diffs-github-auth=${encodeURIComponent(
  JSON.stringify({accessToken: 'ghu_old', login: 'reviewer'}),
)}`

const TEST_TOKEN_KEYS = `1:${btoa(String.fromCodePoint(...new Uint8Array(32).fill(7)))}`

export async function createTestAccounts(): Promise<Accounts> {
  const accounts = await readAccounts({
    store: createMemoryAccountStore(),
    tokenKeys: TEST_TOKEN_KEYS,
  })
  if (accounts === undefined) {
    throw new Error('The test token keys are refused.')
  }
  return accounts
}

export interface TestSignInParams {
  accessToken?: string
  login?: string
  host?: string
}

export interface TestSignIn {
  cookie: string
  readAccounts: () => Promise<Accounts>
}

// A session in a memory store, for the `readAccounts` option of the auth code.
export async function signInForTest({
  accessToken = 'ghu_token',
  login = 'reviewer',
  host = 'revision.city',
}: TestSignInParams = {}): Promise<TestSignIn> {
  const accounts = await createTestAccounts()
  const sessionId = await startAccountSession({
    accounts,
    githubUser: {githubUserId: 1, login, avatarUrl: `https://avatars.example/${login}`},
    grant: {accessToken, accessTokenExpiresAt: undefined},
    host,
    now: new Date(),
  })
  return {cookie: `${SESSION_COOKIE_NAME}=${sessionId}`, readAccounts: async () => accounts}
}
