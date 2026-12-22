import {generateKeyPairSync} from 'node:crypto'
import {expect, test, vi} from 'vitest'
import type {GitHubFetch} from '@/lib/github-http'
import {createAppPublicTokenSource} from './github-app-public-token'

const {privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048})
const PRIVATE_KEY = privateKey.export({type: 'pkcs1', format: 'pem'})
const NOW = Date.parse('2026-12-18T12:00:00Z')
const INSTALLATIONS_URL = 'https://api.github.com/app/installations?per_page=1'
const TOKEN_URL = 'https://api.github.com/app/installations/42/access_tokens'

interface GitHubCall {
  url: string
  method: string
  authorization: string | null
  body: unknown
}

// Answers GitHub's app endpoints and records each call. Each answer to the token
// endpoint takes the next token from the list.
const stubGitHub = ({
  installations = [{id: 42}],
  tokens = ['ghs_1'],
  expiresAt = '2026-12-18T13:00:00Z',
} = {}) => {
  const calls: GitHubCall[] = []
  const remaining = [...tokens]
  const fetchImpl = vi.fn<GitHubFetch>(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const headers = new Headers(init?.headers)
    calls.push({
      url,
      method: init?.method ?? 'GET',
      authorization: headers.get('authorization'),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    })
    if (url === INSTALLATIONS_URL) {
      return Response.json(installations)
    }
    if (url === TOKEN_URL) {
      return Response.json({token: remaining.shift(), expires_at: expiresAt}, {status: 201})
    }
    throw new Error(`Unexpected fetch: ${url}`)
  })
  return {calls, fetchImpl}
}

test('mints a metadata-only installation token as the app and shares it', async () => {
  const github = stubGitHub()
  const tokenSource = createAppPublicTokenSource({
    clientId: 'Iv1.app',
    privateKey: PRIVATE_KEY,
    fetch: github.fetchImpl,
    now: () => NOW,
  })

  const tokens = await Promise.all([tokenSource(), tokenSource()])
  const later = await tokenSource()

  expect(tokens).toEqual(['ghs_1', 'ghs_1'])
  expect(later).toBe('ghs_1')
  expect(github.calls.map(({url, method, body}) => ({url, method, body}))).toEqual([
    {url: INSTALLATIONS_URL, method: 'GET', body: undefined},
    {url: TOKEN_URL, method: 'POST', body: {permissions: {metadata: 'read'}}},
  ])
  expect(github.calls.every((call) => call.authorization?.startsWith('Bearer ey'))).toBe(true)
})

test('mints a new token in the last 5 minutes of the old one', async () => {
  const github = stubGitHub({tokens: ['ghs_1', 'ghs_2']})
  let now = NOW
  const tokenSource = createAppPublicTokenSource({
    clientId: 'Iv1.app',
    privateKey: PRIVATE_KEY,
    fetch: github.fetchImpl,
    now: () => now,
  })

  const first = await tokenSource()
  now = Date.parse('2026-12-18T12:55:01Z')
  const second = await tokenSource()

  expect([first, second]).toEqual(['ghs_1', 'ghs_2'])
})

test('gives no token when the app has no installation', async () => {
  const github = stubGitHub({installations: []})
  const tokenSource = createAppPublicTokenSource({
    clientId: 'Iv1.app',
    privateKey: PRIVATE_KEY,
    fetch: github.fetchImpl,
    now: () => NOW,
  })

  expect(await tokenSource()).toBeUndefined()
  expect(github.calls.map((call) => call.url)).toEqual([INSTALLATIONS_URL])
})

test('gives no token when GitHub refuses, and asks again on the next call', async () => {
  const fetchImpl = vi.fn<GitHubFetch>(async () => new Response(null, {status: 500}))
  const tokenSource = createAppPublicTokenSource({
    clientId: 'Iv1.app',
    privateKey: PRIVATE_KEY,
    fetch: fetchImpl,
    now: () => NOW,
  })

  expect(await tokenSource()).toBeUndefined()
  expect(await tokenSource()).toBeUndefined()
  expect(fetchImpl).toHaveBeenCalledTimes(2)
})

test('gives no token when GitHub never answers, and asks again on the next call', async () => {
  const fetchImpl = vi.fn<GitHubFetch>(
    (_, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new Error('aborted'))
        })
      }),
  )
  const tokenSource = createAppPublicTokenSource({
    clientId: 'Iv1.app',
    privateKey: PRIVATE_KEY,
    fetch: fetchImpl,
    now: () => NOW,
    requestTimeoutMs: 5,
  })

  expect(await tokenSource()).toBeUndefined()
  expect(await tokenSource()).toBeUndefined()
  expect(fetchImpl).toHaveBeenCalledTimes(2)
})
