import {expect, test} from 'bun:test'
import {previewOf, previewUrl} from './preview'

test('each pull request has its own Worker and folder', () => {
  expect(previewOf('12')).toEqual({worker: 'battleground-pr-12', prefix: 'pr-12/'})
})

test('a value that is not a pull request number is refused', () => {
  for (const value of [undefined, '', '12/', '../12']) {
    expect(() => previewOf(value)).toThrow('PR_NUMBER')
  }
})

test('the preview address comes from the wrangler output', () => {
  const output = [
    'Uploaded battleground-pr-12 (2.10 sec)',
    'Deployed battleground-pr-12 triggers (0.40 sec)',
    '  https://battleground-pr-12.acct.workers.dev',
  ].join('\n')
  expect(previewUrl({output, worker: 'battleground-pr-12'})).toBe(
    'https://battleground-pr-12.acct.workers.dev',
  )
})

test('the address of another Worker is not the preview address', () => {
  const output = 'https://battleground-pr-12.acct.workers.dev'
  expect(() => previewUrl({output, worker: 'battleground-pr-1'})).toThrow('battleground-pr-1')
})
