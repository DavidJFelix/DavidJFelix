import {onTestFinished, vi} from 'vitest'
import type {RelayFetch} from './upstream'

export function answeringFetch(answer: Response = new Response('ok')) {
  return vi.fn<RelayFetch>(() => Promise.resolve(answer))
}

// Fails with the abort reason, as `fetch` does when its signal aborts.
function abortOf(signal: AbortSignal | null | undefined): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason))
  })
}

// Reads the whole body before it answers, as a real upstream does, and echoes it back.
export function echoingFetch() {
  return vi.fn<RelayFetch>(async (_input, init) => {
    const body = await Promise.race([new Response(init?.body).blob(), abortOf(init?.signal)])
    return new Response(body)
  })
}

export function stalledFetch() {
  const fetch = vi.fn<RelayFetch>()
  const called = new Promise<void>((resolve) => {
    fetch.mockImplementation((_input, init) => {
      resolve()
      return abortOf(init?.signal)
    })
  })
  return {fetch, called}
}

export function fakeTimeouts() {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']})
  onTestFinished(() => {
    vi.useRealTimers()
  })
}

// A stream body has no Content-Length.
export function streamedRequest(url: string, bytes: Uint8Array<ArrayBuffer>): Request {
  const init: RequestInit & {duplex: 'half'} = {
    method: 'POST',
    body: new Blob([bytes]).stream(),
    duplex: 'half',
  }
  return new Request(url, init)
}

export function failingRequest(url: string, error: Error): Request {
  const init: RequestInit & {duplex: 'half'} = {
    method: 'POST',
    body: new ReadableStream({pull: (controller) => controller.error(error)}),
    duplex: 'half',
  }
  return new Request(url, init)
}
