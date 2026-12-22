import {expect, test} from 'bun:test'
import {type HoneycombFetch, sendHoneycombEvent} from './honeycomb-event'

const key = 'ingest-key'
const fields = {app: 'revision.city', result: 'pass', attempts_used: 1}

// Answers every call with `answer` and keeps each request.
const fakeFetch = (answer: () => Promise<Response>) => {
  const calls: Array<{url: string; headers: Headers; body: string}> = []
  const fetch: HoneycombFetch = async (url, init) => {
    calls.push({
      url: url.href,
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? init.body : '',
    })
    return answer()
  }
  return {fetch, calls}
}

test('an event goes as JSON to the events endpoint of the dataset, with the key', async () => {
  const {fetch, calls} = fakeFetch(async () => new Response(null, {status: 200}))

  expect(await sendHoneycombEvent({key, dataset: 'production-smoke', fields, fetch})).toBeNull()

  expect(calls).toHaveLength(1)
  expect(calls[0]?.url).toBe('https://api.honeycomb.io/1/events/production-smoke')
  expect(calls[0]?.headers.get('x-honeycomb-team')).toBe(key)
  expect(calls[0]?.headers.get('content-type')).toBe('application/json')
  expect(JSON.parse(calls[0]?.body ?? '')).toEqual(fields)
})

test('a refused event returns the status of the answer', async () => {
  const {fetch} = fakeFetch(async () => new Response(null, {status: 401}))

  expect(await sendHoneycombEvent({key, dataset: 'production-smoke', fields, fetch})).toBe(
    'Honeycomb answered HTTP 401',
  )
})

test('a failed request returns its error and does not throw', async () => {
  const {fetch} = fakeFetch(async () => {
    throw new Error('getaddrinfo ENOTFOUND api.honeycomb.io')
  })

  expect(await sendHoneycombEvent({key, dataset: 'production-smoke', fields, fetch})).toBe(
    'getaddrinfo ENOTFOUND api.honeycomb.io',
  )
})
