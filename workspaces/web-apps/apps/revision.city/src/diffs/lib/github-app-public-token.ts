import * as z from 'zod'
import type {GitHubFetch} from '@/lib/github-http'
import {createGitHubRequest} from '@/reviews/lib/github-api'
import {createAppJwt, type GitHubAppKey} from '@/reviews/lib/github-app-auth'
import {isNullish} from './nullish'

// Gives an installation token for reads of public data, so those reads use the
// app's own rate limit. GitHub rejects a GitHub App's client id and secret as
// basic auth on the REST API (401), so only a token gets the app's budget.
export type AppPublicTokenSource = () => Promise<string | undefined>

// Metadata only: a public repository needs no permission, and a private one in
// the installation stays closed to these reads.
const PUBLIC_READ_PERMISSIONS = {metadata: 'read'}

// Installation tokens last an hour. A token is not used in its last 5 minutes.
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000

// Every caller waits on the same mint, so one GitHub answer that never comes
// would hold them all; each mint request ends after this.
const MINT_REQUEST_TIMEOUT_MS = 3000

const installationsSchema = z.array(z.object({id: z.number()}))
const installationTokenSchema = z.object({token: z.string(), expires_at: z.string()})

export interface CreateAppPublicTokenSourceParams extends GitHubAppKey {
  fetch?: GitHubFetch
  now?: () => number
  requestTimeoutMs?: number
}

export function createAppPublicTokenSource({
  clientId,
  privateKey,
  fetch: fetchImpl = fetch,
  now = Date.now,
  requestTimeoutMs = MINT_REQUEST_TIMEOUT_MS,
}: CreateAppPublicTokenSourceParams): AppPublicTokenSource {
  const request = createGitHubRequest({
    token: () => createAppJwt({clientId, privateKey, nowSeconds: Math.floor(now() / 1000)}),
    fetch: (input, init) =>
      fetchImpl(input, {...init, signal: AbortSignal.timeout(requestTimeoutMs)}),
  })
  let current: {token: string; expiresAtMs: number} | undefined
  let pending: Promise<string | undefined> | undefined

  async function mint(): Promise<string | undefined> {
    const installations = await request({
      path: '/app/installations?per_page=1',
      schema: installationsSchema,
    })
    const installation = installations.at(0)
    if (isNullish(installation)) {
      return undefined
    }
    const {token, expires_at} = await request({
      method: 'POST',
      path: `/app/installations/${installation.id}/access_tokens`,
      body: {permissions: PUBLIC_READ_PERMISSIONS},
      schema: installationTokenSchema,
    })
    current = {token, expiresAtMs: Date.parse(expires_at)}
    return token
  }

  return () => {
    if (current && current.expiresAtMs - now() > TOKEN_REFRESH_MARGIN_MS) {
      return Promise.resolve(current.token)
    }
    pending ??= mint()
      .catch(() => undefined)
      .finally(() => {
        pending = undefined
      })
    return pending
  }
}

let workerTokenSource: AppPublicTokenSource | undefined

export function readAppPublicTokenSource(): AppPublicTokenSource | undefined {
  const clientId = process.env.GITHUB_APP_CLIENT_ID
  const privateKey = process.env.GITHUB_APP_PRIVATE_KEY
  if (isNullish(clientId) || clientId === '' || isNullish(privateKey) || privateKey === '') {
    return undefined
  }
  workerTokenSource ??= createAppPublicTokenSource({clientId, privateKey})
  return workerTokenSource
}
