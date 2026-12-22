import {expect, test} from 'vitest'
import {htmlPageToMarkdown, negotiateMarkdown, prefersMarkdown} from './markdown-for-agents'

const page = (head: string, body: string): string =>
  `<!doctype html><html><head>${head}</head><body>${body}</body></html>`

const fullPage = page(
  '<title>On Running | djf.io</title><meta name="description" content="A post about running">',
  '<header><nav><a href="/blog">Blog</a></nav></header>' +
    '<main><h1>On Running</h1><p>I like to <em>run</em>.</p></main>' +
    '<footer>© David J Felix</footer>',
)

const markdownRequest = (init?: RequestInit): Request =>
  new Request('https://djf.io/', {headers: {accept: 'text/markdown'}, ...init})

const htmlRequest = (init?: RequestInit): Request =>
  new Request('https://djf.io/', {headers: {accept: 'text/html'}, ...init})

const htmlResponse = (body: string, init?: ResponseInit): Response =>
  new Response(body, {headers: {'content-type': 'text/html; charset=utf-8'}, ...init})

test('prefersMarkdown is false without an Accept header', () => {
  expect(prefersMarkdown(null)).toBe(false)
})

test('prefersMarkdown accepts a bare text/markdown', () => {
  expect(prefersMarkdown('text/markdown')).toBe(true)
})

test('prefersMarkdown leaves browser and wildcard Accept headers on html', () => {
  expect(prefersMarkdown('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8')).toBe(
    false,
  )
  expect(prefersMarkdown('*/*')).toBe(false)
})

test('prefersMarkdown respects an explicit preference for html', () => {
  expect(prefersMarkdown('text/markdown;q=0.5, text/html')).toBe(false)
})

test('prefersMarkdown converts when markdown outranks html', () => {
  expect(prefersMarkdown('text/html;q=0.4, text/markdown;q=0.8')).toBe(true)
})

test('prefersMarkdown treats an explicit tie as a markdown request', () => {
  expect(prefersMarkdown('text/html, text/markdown')).toBe(true)
})

test('prefersMarkdown treats q=0 as not acceptable', () => {
  expect(prefersMarkdown('text/markdown;q=0')).toBe(false)
})

test('prefersMarkdown ignores case and whitespace', () => {
  expect(prefersMarkdown(' TEXT/MARKDOWN ; Q=0.9 ')).toBe(true)
})

test('prefersMarkdown treats a malformed q as not acceptable', () => {
  expect(prefersMarkdown('text/markdown;q=1..')).toBe(false)
})

test('prefersMarkdown keeps the strongest of duplicate ranges', () => {
  expect(prefersMarkdown('text/markdown;q=0.1, text/markdown')).toBe(true)
})

test('htmlPageToMarkdown extracts frontmatter and converts only the main content', () => {
  const {markdown} = htmlPageToMarkdown(fullPage)
  expect(markdown.startsWith('---\n')).toBe(true)
  expect(markdown).toContain('title: "On Running | djf.io"')
  expect(markdown).toContain('description: "A post about running"')
  expect(markdown).toContain('# On Running')
  expect(markdown).toContain('*run*')
  expect(markdown).not.toContain('Blog')
  expect(markdown).not.toContain('©')
})

test('htmlPageToMarkdown escapes frontmatter values', () => {
  const title = 'He said "hi": twice | djf.io'
  const {markdown} = htmlPageToMarkdown(page(`<title>${title}</title>`, '<main>x</main>'))
  expect(markdown).toContain(`title: ${JSON.stringify(title)}`)
})

test('htmlPageToMarkdown renders GitHub-flavored tables and strikethrough', () => {
  const {markdown} = htmlPageToMarkdown(
    page(
      '',
      '<main><table><thead><tr><th>pace</th></tr></thead><tbody><tr><td>slow</td></tr></tbody></table><p><del>gone</del></p></main>',
    ),
  )
  expect(markdown).toContain('| pace |')
  expect(markdown).toContain('| slow |')
  expect(markdown).toContain('~~gone~~')
})

test('htmlPageToMarkdown falls back to the body when there is no main', () => {
  const {markdown} = htmlPageToMarkdown(page('', '<p>no landmarks here</p>'))
  expect(markdown).toContain('no landmarks here')
})

test('htmlPageToMarkdown omits frontmatter when the page has no title or description', () => {
  const {markdown} = htmlPageToMarkdown(page('<title></title>', '<main>bare</main>'))
  expect(markdown).not.toContain('---')
  expect(markdown).toBe('bare\n')
})

test('htmlPageToMarkdown skips a description meta without content', () => {
  const {markdown} = htmlPageToMarkdown(
    page('<title>t</title><meta name="description">', '<main>x</main>'),
  )
  expect(markdown).toContain('title: "t"')
  expect(markdown).not.toContain('description:')
})

test('htmlPageToMarkdown reports tokens at four characters per token', () => {
  const {markdown, tokens} = htmlPageToMarkdown(fullPage)
  expect(tokens).toBe(Math.ceil(markdown.length / 4))
  expect(tokens).toBeGreaterThan(0)
})

test('negotiateMarkdown converts an html page for a markdown request', async () => {
  const response = await negotiateMarkdown(markdownRequest(), htmlResponse(fullPage))
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8')
  expect(response.headers.get('vary')).toBe('accept')
  const body = await response.text()
  expect(response.headers.get('x-markdown-tokens')).toBe(String(Math.ceil(body.length / 4)))
  expect(body).toContain('# On Running')
})

test('negotiateMarkdown carries page headers through but drops the html-specific ones', async () => {
  const response = await negotiateMarkdown(
    markdownRequest(),
    htmlResponse(fullPage, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'max-age=3600',
        'content-encoding': 'identity',
        etag: '"html-rev-1"',
        vary: 'accept-encoding',
      },
    }),
  )
  expect(response.headers.get('cache-control')).toBe('max-age=3600')
  expect(response.headers.get('etag')).toBeNull()
  expect(response.headers.get('content-encoding')).toBeNull()
  expect(response.headers.get('vary')).toBe('accept-encoding, accept')
})

test('negotiateMarkdown matches the content type case-insensitively', async () => {
  const response = await negotiateMarkdown(
    markdownRequest(),
    new Response(fullPage, {headers: {'content-type': 'TEXT/HTML'}}),
  )
  expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8')
})

test('negotiateMarkdown passes non-GET requests through untouched', async () => {
  const original = htmlResponse(fullPage)
  const response = await negotiateMarkdown(markdownRequest({method: 'POST'}), original)
  expect(response).toBe(original)
})

test('negotiateMarkdown keeps an html answer whole and adds vary accept', async () => {
  const original = htmlResponse(fullPage, {status: 203, statusText: 'Non-Authoritative'})
  const response = await negotiateMarkdown(htmlRequest(), original)
  expect(response.status).toBe(203)
  expect(response.statusText).toBe('Non-Authoritative')
  expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
  expect(response.headers.get('vary')).toBe('accept')
  expect(original.bodyUsed).toBe(false)
  expect(response.body).toBe(original.body)
  expect(await response.text()).toBe(fullPage)
})

test('negotiateMarkdown gives a HEAD of a page the vary of GET without converting it', async () => {
  const response = await negotiateMarkdown(
    markdownRequest({method: 'HEAD'}),
    htmlResponse('', {headers: {'content-type': 'text/html'}}),
  )
  expect(response.headers.get('content-type')).toBe('text/html')
  expect(response.headers.get('vary')).toBe('accept')
})

test.each([
  {order: 'html first', first: htmlRequest, second: markdownRequest},
  {order: 'markdown first', first: markdownRequest, second: htmlRequest},
])('negotiateMarkdown varies both forms of a page on accept, $order', async ({first, second}) => {
  const answers = [
    await negotiateMarkdown(first(), htmlResponse(fullPage)),
    await negotiateMarkdown(second(), htmlResponse(fullPage)),
  ]
  expect(new Set(answers.map((answer) => answer.headers.get('content-type'))).size).toBe(2)
  expect(answers.map((answer) => answer.headers.get('vary'))).toEqual(['accept', 'accept'])
})

test.each([
  {vary: 'accept-encoding', expected: 'accept-encoding, accept'},
  {vary: 'Accept-Encoding, ACCEPT', expected: 'Accept-Encoding, ACCEPT'},
  {vary: '*', expected: '*'},
])('negotiateMarkdown turns a page vary of $vary into $expected', async ({vary, expected}) => {
  const variedPage = (): Response =>
    htmlResponse(fullPage, {headers: {'content-type': 'text/html', vary}})
  const htmlAnswer = await negotiateMarkdown(htmlRequest(), variedPage())
  const markdownAnswer = await negotiateMarkdown(markdownRequest(), variedPage())
  expect(htmlAnswer.headers.get('vary')).toBe(expected)
  expect(markdownAnswer.headers.get('vary')).toBe(expected)
})

test('negotiateMarkdown passes error responses through', async () => {
  const original = htmlResponse('<html><body>missing</body></html>', {status: 404})
  const response = await negotiateMarkdown(markdownRequest(), original)
  expect(response).toBe(original)
})

test('negotiateMarkdown passes non-html responses through', async () => {
  const original = new Response('{}', {headers: {'content-type': 'application/json'}})
  const response = await negotiateMarkdown(markdownRequest(), original)
  expect(response).toBe(original)
})

test('negotiateMarkdown passes responses without a content type through', async () => {
  const original = new Response(null, {status: 200})
  const response = await negotiateMarkdown(markdownRequest(), original)
  expect(response).toBe(original)
})
