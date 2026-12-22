import {expect, test} from 'bun:test'
import type {GhClient, GhResponse} from './github-api'
import {listAll, makeGhClient, paginate} from './github-api'

interface FetchCall {
  readonly url: string
  readonly init?: RequestInit
}

function fakeFetch(response: Response): {
  fetch: (url: string, init?: RequestInit) => Promise<Response>
  calls: FetchCall[]
} {
  const calls: FetchCall[] = []
  return {
    fetch: async (url, init) => {
      calls.push({url, init})
      return response
    },
    calls,
  }
}

test('the client sends the token, the user agent, and the payload as JSON', async () => {
  const {fetch, calls} = fakeFetch(Response.json({id: 9}, {status: 201}))
  const gh = makeGhClient({token: 'tok', userAgent: 'preview-comment', fetch})

  const res = await gh('POST', '/repos/o/r/issues/7/comments', {body: 'hi'})

  expect(res).toEqual({status: 201, body: {id: 9}})
  expect(calls).toEqual([
    {
      url: 'https://api.github.com/repos/o/r/issues/7/comments',
      init: {
        method: 'POST',
        headers: {
          authorization: 'Bearer tok',
          accept: 'application/vnd.github+json',
          'user-agent': 'preview-comment',
        },
        body: '{"body":"hi"}',
      },
    },
  ])
})

test('the client sends no body without a payload', async () => {
  const {fetch, calls} = fakeFetch(Response.json([]))
  const gh = makeGhClient({token: 'tok', userAgent: 'revision-city-links', fetch})

  await gh('GET', '/repos/o/r/pulls/7/commits')

  expect(calls[0]?.init?.body).toBeUndefined()
})

test('a 204 answer has no body', async () => {
  const {fetch} = fakeFetch(new Response(null, {status: 204}))
  const gh = makeGhClient({token: 'tok', userAgent: 'preview-comment', fetch})

  expect(await gh('DELETE', '/repos/o/r/issues/comments/4')).toEqual({
    status: 204,
    body: undefined,
  })
})

test('an error answer keeps its text body', async () => {
  const {fetch} = fakeFetch(new Response('{"message":"Not Found"}', {status: 404}))
  const gh = makeGhClient({token: 'tok', userAgent: 'preview-comment', fetch})

  expect(await gh('DELETE', '/repos/o/r/issues/comments/4')).toEqual({
    status: 404,
    body: '{"message":"Not Found"}',
  })
})

// Serves one answer per page number and records each requested path.
function pagedGh(answer: (page: number) => GhResponse): {gh: GhClient; paths: string[]} {
  const paths: string[] = []
  const gh: GhClient = async (_method, path) => {
    paths.push(path)
    return answer(Number(new URLSearchParams(path.split('?')[1]).get('page')))
  }
  return {gh, paths}
}

const numbers = (from: number, count: number) => Array.from({length: count}, (_, i) => from + i)
const toNumbers = (body: unknown): readonly number[] =>
  Array.isArray(body) ? body.map(Number) : []

test('the page walk asks for 100 items a page and stops after a short page', async () => {
  const {gh, paths} = pagedGh((page) => ({
    status: 200,
    body: page === 1 ? numbers(0, 100) : numbers(100, 5),
  }))

  const items = await listAll({gh, path: '/list', items: toNumbers})

  expect(items).toEqual(numbers(0, 105))
  expect(paths).toEqual(['/list?per_page=100&page=1', '/list?per_page=100&page=2'])
})

test('a page walk that ends on a full page asks once more and stops on an empty page', async () => {
  const {gh, paths} = pagedGh((page) => ({status: 200, body: page === 1 ? numbers(0, 100) : []}))

  const items = await listAll({gh, path: '/list', items: toNumbers})

  expect(items).toHaveLength(100)
  expect(paths).toHaveLength(2)
})

test('a failed first page goes back to the caller', async () => {
  const {gh} = pagedGh(() => ({status: 422, body: 'No common ancestor'}))

  expect(await paginate({gh, path: '/compare/a...b', items: () => []})).toEqual({
    ok: false,
    failure: {status: 422, body: 'No common ancestor'},
  })
})

test('a failed later page is an error', async () => {
  const {gh} = pagedGh((page) =>
    page === 1 ? {status: 200, body: numbers(0, 100)} : {status: 502, body: 'Bad Gateway'},
  )

  await expect(paginate({gh, path: '/list', items: toNumbers})).rejects.toThrow(
    'GitHub API GET /list?per_page=100&page=2 -> HTTP 502 Bad Gateway',
  )
})

test('listAll makes a failed first page an error', async () => {
  const {gh} = pagedGh(() => ({status: 403, body: 'rate limited'}))

  await expect(listAll({gh, path: '/list', items: () => []})).rejects.toThrow(
    'GitHub API GET /list -> HTTP 403 rate limited',
  )
})
