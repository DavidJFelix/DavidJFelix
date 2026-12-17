import {vi} from 'vitest'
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

export function stalledFetch() {
  return vi.fn<RelayFetch>((_input, init) => abortOf(init?.signal))
}

// Vitest fake timers do not drive `AbortSignal.timeout`, so the test fires the time limit itself.
export function controlledTimeLimit() {
  const controller = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal)
  const expire = () => controller.abort(new DOMException('The operation timed out', 'TimeoutError'))
  return {timeout, expire}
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
