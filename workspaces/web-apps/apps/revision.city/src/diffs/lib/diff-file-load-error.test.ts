import {i18n} from '@pierre/diffs'
import {expect, test} from 'vitest'

import {createDiffFileLoadError, setSeparatorFailureLabel} from './diff-file-load-error'

const FAILED_TO_LOAD_LINES = 'Failed to load lines'
const PROXY_PAGE = '<!doctype html><html><body><h1>Bad gateway</h1></body></html>'

function readSeparatorFailureLabel(): string {
  return i18n.t('failedToLoadUnchangedLines')
}

function showFileTooLarge() {
  setSeparatorFailureLabel(createDiffFileLoadError({body: '', status: 413}))
}

test.each([
  {status: 401, label: `${FAILED_TO_LOAD_LINES}: sign in with GitHub`},
  {status: 413, label: `${FAILED_TO_LOAD_LINES}: file is over 5 MB`},
  {status: 422, label: `${FAILED_TO_LOAD_LINES}: not a text file`},
  {status: 429, label: `${FAILED_TO_LOAD_LINES}: rate limited, try again later`},
])('adds the reason for a $status answer to the separator label', ({status, label}) => {
  setSeparatorFailureLabel(createDiffFileLoadError({body: '{"error":"Upstream text."}', status}))

  expect(readSeparatorFailureLabel()).toBe(label)
})

test.each([
  {name: 'a 500 answer', error: createDiffFileLoadError({body: '{"error":"x"}', status: 500})},
  {name: 'a 404 answer', error: createDiffFileLoadError({body: PROXY_PAGE, status: 404})},
  {name: 'a 400 answer', error: createDiffFileLoadError({body: '', status: 400})},
  {name: 'a 304 answer', error: createDiffFileLoadError({body: '', status: 304})},
  {name: 'a network failure', error: new TypeError('Failed to fetch')},
  {name: 'a value that is not an error', error: 'offline'},
])('puts back the plain separator label for $name', ({error}) => {
  showFileTooLarge()

  setSeparatorFailureLabel(error)

  expect(readSeparatorFailureLabel()).toBe(FAILED_TO_LOAD_LINES)
})

test.each([
  {body: '{"error":"Too large."}', message: 'Diffs file loader failed (413): Too large.'},
  {body: '{"error":""}', message: 'Diffs file loader failed (413): {"error":""}'},
  {body: PROXY_PAGE, message: `Diffs file loader failed (413): ${PROXY_PAGE}`},
  {body: '', message: 'Diffs file loader failed (413).'},
])('keeps the status and the detail in the message for the console', ({body, message}) => {
  expect(createDiffFileLoadError({body, status: 413}).message).toBe(message)
})
