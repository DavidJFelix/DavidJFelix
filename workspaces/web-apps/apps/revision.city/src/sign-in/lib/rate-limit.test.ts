import {expect, test} from 'vitest'
import {formatRetryAdvice, getSignInRateLimitedURL, readSignInRateLimit} from './rate-limit'

const RETURN_TO = '/diffs/o/r/pull/1?tab=symbols'

test.each([
  {name: 'a retry time', retryAfterSeconds: 300},
  {name: 'no retry time', retryAfterSeconds: undefined},
])('the page address keeps the return path with $name', ({retryAfterSeconds}) => {
  const url = new URL(
    getSignInRateLimitedURL({returnTo: RETURN_TO, retryAfterSeconds}),
    'https://site.example',
  )

  expect(url.pathname).toBe('/sign-in-rate-limited')
  expect(readSignInRateLimit(Object.fromEntries(url.searchParams))).toEqual({
    returnTo: RETURN_TO,
    retryAfterSeconds,
  })
})

test.each(['https://evil.test/x', '//evil.test/x', 'diffs', 7, undefined])(
  'readSignInRateLimit sends the visitor to /diffs for the return path %s',
  (returnTo) => {
    expect(readSignInRateLimit({returnTo}).returnTo).toBe('/diffs')
  },
)

test.each(['soon', '-5', '0', '1.5', '', null, undefined])(
  'readSignInRateLimit drops the retry time %j and keeps its key',
  (retryAfterSeconds) => {
    expect(readSignInRateLimit({returnTo: RETURN_TO, retryAfterSeconds})).toStrictEqual({
      returnTo: RETURN_TO,
      retryAfterSeconds: undefined,
    })
  },
)

test.each([
  [undefined, 'Try again in a few minutes.'],
  [30, 'Try again in about 1 minute.'],
  [61, 'Try again in about 2 minutes.'],
  [300, 'Try again in about 5 minutes.'],
])('formatRetryAdvice(%s) is "%s"', (retryAfterSeconds, advice) => {
  expect(formatRetryAdvice(retryAfterSeconds)).toBe(advice)
})
