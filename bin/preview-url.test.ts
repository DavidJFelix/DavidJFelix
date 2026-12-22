import {expect, test} from 'bun:test'
import {previewUrl, resolveSubdomain} from './preview-url'

// The fixtures' workers.dev subdomain is an identifier. cSpell:ignore felixdj

test('builds the deterministic alias URL from the pr number, worker name, and subdomain', () => {
  expect(previewUrl({prNumber: '42', workerName: 'startchi-com', subdomain: 'felixdj'})).toBe(
    'https://pr-42-startchi-com.felixdj.workers.dev/',
  )
})

test('reads the subdomain from the Cloudflare API with the bearer token', async () => {
  const calls: Array<{url: string; headers: unknown}> = []
  const fetchImpl = async (url: string, init?: RequestInit) => {
    calls.push({url, headers: init?.headers})
    return Response.json({success: true, result: {subdomain: 'felixdj'}})
  }
  expect(await resolveSubdomain({accountId: 'acct', apiToken: 'tok', fetch: fetchImpl})).toBe(
    'felixdj',
  )
  expect(calls).toEqual([
    {
      url: 'https://api.cloudflare.com/client/v4/accounts/acct/workers/subdomain',
      headers: {authorization: 'Bearer tok'},
    },
  ])
})

test('rejects an unsuccessful API response with its status and errors', async () => {
  await expect(
    resolveSubdomain({
      accountId: 'acct',
      apiToken: 'tok',
      fetch: async () =>
        Response.json(
          {success: false, errors: [{code: 10000, message: 'Authentication error'}]},
          {status: 403},
        ),
    }),
  ).rejects.toThrow('HTTP 403')
})

test('rejects a successful response that carries no subdomain', async () => {
  // An account with workers.dev disabled answers success with a null result.
  await expect(
    resolveSubdomain({
      accountId: 'acct',
      apiToken: 'tok',
      fetch: async () => Response.json({success: true, result: null}),
    }),
  ).rejects.toThrow('HTTP 200')
})
