import {expect, test} from 'vitest'

import {createDiffFileLoadError, getDiffFileLoadErrorText} from './diff-file-load-error'

const FALLBACK_TEXT = 'Could not load the file. Try again.'
const PROXY_PAGE = '<!doctype html><html><body><h1>Bad gateway</h1></body></html>'
const GITHUB_NOT_FOUND = JSON.stringify({
  error: 'GitHub file contents failed (404): {"message":"Not Found","status":"404"}',
})

test.each([
  {status: 413, error: 'src/a.ts is larger than 5 MB, so the viewer cannot expand it.'},
  {status: 422, error: 'src/a.ts is not a text file, so the viewer cannot expand it.'},
  {status: 401, error: 'GitHub file expansion requires signing in with GitHub.'},
  {status: 429, error: 'GitHub rate limit exceeded. Sign in with GitHub to raise the limit.'},
])('shows the server text of a $status answer', ({status, error}) => {
  const loadError = createDiffFileLoadError({body: JSON.stringify({error}), status})

  expect(getDiffFileLoadErrorText(loadError)).toBe(error)
})

test.each([
  {name: 'a 500 answer', status: 500, body: '{"error":"TypeError: x is undefined\\n    at f"}'},
  {name: 'a 404 HTML page', status: 404, body: PROXY_PAGE},
  {name: 'a 404 answer of GitHub', status: 404, body: GITHUB_NOT_FOUND},
  {name: 'a 400 answer', status: 400, body: '{"error":"Unsupported GitHub file path."}'},
  {name: 'a 502 HTML page', status: 502, body: PROXY_PAGE},
  {name: 'a 3xx answer', status: 304, body: '{"error":"Not modified."}'},
  {name: 'a 413 answer with an empty error', status: 413, body: '{"error":""}'},
  {name: 'a 413 answer whose JSON is not an object', status: 413, body: '"Too large"'},
  {name: 'a 413 answer with no body', status: 413, body: ''},
])('shows the fixed sentence for $name', ({status, body}) => {
  expect(getDiffFileLoadErrorText(createDiffFileLoadError({body, status}))).toBe(FALLBACK_TEXT)
})

test.each([
  {name: 'a network failure', error: new TypeError('Failed to fetch')},
  {name: 'a value that is not an error', error: 'offline'},
])('shows the fixed sentence for $name', ({error}) => {
  expect(getDiffFileLoadErrorText(error)).toBe(FALLBACK_TEXT)
})

test.each([
  {body: '{"error":"Too large."}', message: 'Diffs file loader failed (413): Too large.'},
  {body: PROXY_PAGE, message: `Diffs file loader failed (413): ${PROXY_PAGE}`},
  {body: '', message: 'Diffs file loader failed (413).'},
])('keeps the status and the detail in the message for the console', ({body, message}) => {
  expect(createDiffFileLoadError({body, status: 413}).message).toBe(message)
})
