import {expect, test, vi} from 'vitest'
import {type CaptureServerError, reportServerErrorResponse} from './server-error-response'

const callback = 'https://revision.city/api/auth/github/callback?code=secret-code&state=s'

test('reportServerErrorResponse captures a 5xx as its own issue, by method, route, and status', () => {
  const captureServerError = vi.fn<CaptureServerError>()

  reportServerErrorResponse({
    request: new Request(callback),
    response: new Response('GitHub sign-in failed. Try again.', {status: 502}),
    captureServerError,
  })

  const [report] = captureServerError.mock.calls[0] ?? []
  expect(captureServerError).toHaveBeenCalledOnce()
  expect(report?.error.name).toBe('ServerErrorResponse')
  expect(report?.error.message).toBe('GET /api/auth/github/callback answered 502')
  expect(report?.level).toBe('error')
  expect(report?.fingerprint).toEqual([
    'server-error-response',
    'GET',
    '/api/auth/github/callback',
    '502',
  ])
})

test('reportServerErrorResponse titles a viewer failure by its route, not the repository path', () => {
  const captureServerError = vi.fn<CaptureServerError>()

  reportServerErrorResponse({
    request: new Request('https://revision.city/diffs/github.com/owner/repo/pull/7'),
    response: new Response(null, {status: 502}),
    captureServerError,
  })

  const [report] = captureServerError.mock.calls[0] ?? []
  expect(report?.error.message).toBe('GET /diffs/$path answered 502')
  expect(report?.fingerprint).toEqual(['server-error-response', 'GET', '/diffs/$path', '502'])
})

test.each([200, 302, 400, 404])('reportServerErrorResponse ignores a %i', (status) => {
  const captureServerError = vi.fn<CaptureServerError>()

  reportServerErrorResponse({
    request: new Request(callback),
    response: new Response(null, {status}),
    captureServerError,
  })

  expect(captureServerError).not.toHaveBeenCalled()
})

test('reportServerErrorResponse ignores a 500 after the visitor disconnected', () => {
  const captureServerError = vi.fn<CaptureServerError>()
  const disconnect = new AbortController()
  disconnect.abort(new DOMException('The client has disconnected', 'AbortError'))

  reportServerErrorResponse({
    request: new Request('https://revision.city/api/inbox', {signal: disconnect.signal}),
    response: new Response(null, {status: 500}),
    captureServerError,
  })

  expect(captureServerError).not.toHaveBeenCalled()
})

test('reportServerErrorResponse ignores a 5xx from the Sentry tunnel', () => {
  const captureServerError = vi.fn<CaptureServerError>()

  reportServerErrorResponse({
    request: new Request('https://revision.city/bugs', {method: 'POST'}),
    response: new Response(null, {status: 503}),
    captureServerError,
  })

  expect(captureServerError).not.toHaveBeenCalled()
})
