import {expect, test} from 'vitest'
import {checkRoute, DEV_ENTRY, fetchSameOrigin, type SmokeFetch} from './check-route'

const BASE = 'http://127.0.0.1:4000'
const PAGE = '<html><link href="/assets/app.css"><script src="/assets/app.js"></script></html>'
const OTHER_ORIGIN = 'https://example.com'
// cSpell:words cloudflareaccess -- the hostname every Access login page lives under
const ACCESS_LOGIN = 'https://team.cloudflareaccess.com/cdn-cgi/access/login/app'

type Answer = () => Response

const page =
  (html: string): Answer =>
  () =>
    new Response(html, {headers: {'content-type': 'text/html'}})
const file =
  (contentType: string, headers: Record<string, string> = {}): Answer =>
  () =>
    new Response('', {headers: {'content-type': contentType, ...headers}})
const status =
  (code: number): Answer =>
  () =>
    new Response(null, {status: code})
const redirectTo =
  (location: string): Answer =>
  () =>
    new Response(null, {status: 302, headers: {location}})

// Answers each URL from the table, follows a redirect as a real fetch does unless the request
// asks it not to, and records every request.
function fakeFetch(answers: Readonly<Record<string, Answer>>) {
  const requests: Array<{url: string; headers: HeadersInit | undefined}> = []
  const fetch: SmokeFetch = async (url, init) => {
    requests.push({url: url.href, headers: init.headers})
    const response = answers[url.href]?.() ?? new Response(null, {status: 404})
    const location = response.headers.get('location')
    if (location === null || init.redirect === 'manual') {
      return response
    }
    return fetch(new URL(location, url), init)
  }
  return {fetch, requests}
}

const servedApp = {
  [`${BASE}/`]: page(PAGE),
  [`${BASE}/assets/app.css`]: file('text/css'),
  [`${BASE}/assets/app.js`]: file('text/javascript'),
}

test('a route passes when the page and every client asset serve', async () => {
  const {fetch, requests} = fakeFetch(servedApp)

  expect(await checkRoute({base: BASE, route: '/', fetch})).toBeNull()
  expect(requests.map(({url}) => url).toSorted()).toEqual(Object.keys(servedApp).toSorted())
})

test('the page and each asset carry the headers', async () => {
  const {fetch, requests} = fakeFetch(servedApp)
  const headers = {'CF-Access-Client-Id': 'id'}

  await checkRoute({base: BASE, route: '/', fetch, headers})

  expect(requests.map((request) => request.headers)).toEqual([headers, headers, headers])
})

test('the headers never go to another origin that a page or an asset redirects to', async () => {
  const pageRedirect = fakeFetch({...servedApp, [`${BASE}/`]: redirectTo(`${OTHER_ORIGIN}/`)})
  const assetRedirect = fakeFetch({
    ...servedApp,
    [`${BASE}/assets/app.js`]: redirectTo(`${OTHER_ORIGIN}/app.js`),
  })
  const headers = {'CF-Access-Client-Secret': 'secret'}

  await checkRoute({base: BASE, route: '/', fetch: pageRedirect.fetch, headers})
  await checkRoute({base: BASE, route: '/', fetch: assetRedirect.fetch, headers})

  const requested = [...pageRedirect.requests, ...assetRedirect.requests].map(({url}) => url)
  expect(requested.filter((url) => !url.startsWith(BASE))).toEqual([])
})

test('an asset path that points to another origin is never fetched', async () => {
  const {fetch, requests} = fakeFetch({
    ...servedApp,
    [`${BASE}/`]: page(
      '<html><script src="//cdn.example.com/a.js"></script>' +
        '<script src="/\\cdn.example.com/b.js"></script><script src="/assets/app.js"></script></html>',
    ),
  })

  expect(await checkRoute({base: BASE, route: '/', fetch})).toBeNull()
  expect(requests.map(({url}) => url)).toEqual([`${BASE}/`, `${BASE}/assets/app.js`])
})

test('an asset that the page names twice is fetched once', async () => {
  const {fetch, requests} = fakeFetch({
    [`${BASE}/`]: page('<html><script src="/a.js"></script><link href="/a.js"></html>'),
    [`${BASE}/a.js`]: file('text/javascript'),
  })

  expect(await checkRoute({base: BASE, route: '/', fetch})).toBeNull()
  expect(requests).toHaveLength(2)
})

test('a relative asset path resolves from the page, as SvelteKit writes it', async () => {
  const {fetch} = fakeFetch({
    [`${BASE}/blog/post`]: page('<html><script src="../_app/immutable/start.js"></script></html>'),
    [`${BASE}/_app/immutable/start.js`]: file('text/javascript'),
  })

  expect(await checkRoute({base: BASE, route: '/blog/post', fetch})).toBeNull()
})

test('a relative asset path resolves from the page after a same-origin redirect', async () => {
  const {fetch} = fakeFetch({
    [`${BASE}/blog`]: redirectTo('/blog/'),
    [`${BASE}/blog/`]: page('<html><script src="./app.js"></script></html>'),
    [`${BASE}/blog/app.js`]: file('text/javascript'),
  })

  expect(await checkRoute({base: BASE, route: '/blog', fetch})).toBeNull()
})

test.each([
  {
    name: 'an error status',
    answer: status(500),
    problem: '/ -> HTTP 500',
  },
  {
    name: 'a cut page',
    answer: page('<html><script src="/assets/app.js"></script>'),
    problem: '/ -> response is not a complete HTML document',
  },
  {
    name: 'a dev-mode bundle',
    answer: page(`<html><script src="/@id/${DEV_ENTRY}"></script>${PAGE}</html>`),
    problem: '/ -> serves a dev-mode bundle (dev virtual entry present)',
  },
  {
    name: 'no client asset',
    answer: page('<html><img src="/logo.png"></html>'),
    problem: '/ -> names no client asset (.js or .css)',
  },
  {
    name: 'only an asset on another origin',
    answer: page('<html><script src="//cdn.example.com/app.js"></script></html>'),
    problem: '/ -> names no client asset (.js or .css)',
  },
  {
    name: 'only an asset that a backslash sends to another origin',
    answer: page('<html><script src="/\\cdn.example.com/app.js"></script></html>'),
    problem: '/ -> names no client asset (.js or .css)',
  },
  {
    name: 'a redirect to another origin',
    answer: redirectTo(`${OTHER_ORIGIN}/`),
    problem: `/ -> redirected to another origin, ${OTHER_ORIGIN}`,
  },
  {
    name: 'a redirect to the Access login page',
    answer: redirectTo(ACCESS_LOGIN),
    problem: expect.stringContaining('/ -> redirected to the Cloudflare Access login page'),
  },
  {
    name: 'a redirect loop',
    answer: redirectTo('/'),
    problem: '/ -> more than 5 redirects',
  },
  {
    name: 'a redirect status with no Location',
    answer: status(302),
    problem: '/ -> HTTP 302',
  },
])('a page fails on $name', async ({answer, problem}) => {
  const {fetch} = fakeFetch({...servedApp, [`${BASE}/`]: answer})

  expect(await checkRoute({base: BASE, route: '/', fetch})).toEqual(problem)
})

test.each([
  {
    name: 'a missing file',
    answer: status(404),
    problem: 'HTTP 404',
  },
  {
    name: 'an HTML page in place of the file',
    answer: file('text/html; charset=utf-8'),
    problem: 'answers with an HTML page, not the file',
  },
  {
    name: 'a redirect to another origin',
    answer: redirectTo(`${OTHER_ORIGIN}/app.js`),
    problem: `redirected to another origin, ${OTHER_ORIGIN}`,
  },
])('an asset fails on $name', async ({answer, problem}) => {
  const {fetch} = fakeFetch({...servedApp, [`${BASE}/assets/app.js`]: answer})

  expect(await checkRoute({base: BASE, route: '/', fetch})).toBe(
    `/ asset /assets/app.js -> ${problem}`,
  )
})

test('an asset fails without immutable Cache-Control when the check asks for it', async () => {
  const {fetch} = fakeFetch({
    ...servedApp,
    [`${BASE}/assets/app.css`]: file('text/css', {'cache-control': 'max-age=31536000, immutable'}),
    [`${BASE}/assets/app.js`]: file('text/javascript', {'cache-control': 'max-age=0'}),
  })

  expect(await checkRoute({base: BASE, route: '/', fetch, immutableAssets: true})).toBe(
    '/ asset /assets/app.js -> no immutable Cache-Control (check public/_headers)',
  )
})

test('an asset without immutable Cache-Control passes when the check does not ask', async () => {
  const {fetch} = fakeFetch(servedApp)

  expect(await checkRoute({base: BASE, route: '/', fetch})).toBeNull()
})

test('fetchSameOrigin gives the last response and its URL after a same-origin redirect', async () => {
  const {fetch, requests} = fakeFetch({
    [`${BASE}/old`]: redirectTo('/new'),
    [`${BASE}/new`]: page(PAGE),
  })

  const fetched = await fetchSameOrigin({url: new URL(`${BASE}/old`), fetch})

  expect(fetched).toEqual({response: expect.any(Response), url: new URL(`${BASE}/new`)})
  expect(requests).toEqual([
    {url: `${BASE}/old`, headers: {}},
    {url: `${BASE}/new`, headers: {}},
  ])
})
