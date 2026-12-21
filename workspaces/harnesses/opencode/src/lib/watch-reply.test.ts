import {expect, test, vi} from 'vitest'
import {DEADLINE_END, watchReply} from './watch-reply'

const REASONING = 'data: {"choices":[{"index":0,"delta":{"reasoning":"Let me check"}}]}\n\n'

const FINISH = 'data: {"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}\n\n'

const USAGE = 'data: {"choices":[],"usage":{"completion_tokens":8}}\n\ndata: [DONE]\n\n'

interface ProviderStream {
  response: Response
  cancelled: () => boolean
}

// The provider sends the chunks and then keeps the stream open.
function openProviderStream(chunks: readonly string[], status = 200): ProviderStream {
  let isCancelled = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(new TextEncoder().encode(chunk))
      }
    },
    cancel() {
      isCancelled = true
    },
  })
  return {
    response: new Response(body, {status, headers: {'content-type': 'text/event-stream'}}),
    cancelled: () => isCancelled,
  }
}

const SOON = 20

const NO_EMPTY_STOP = {isCut: true, onEmptyStop: () => undefined}

const EMPTY_STOP = 'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n'

test('at the deadline the stream ends as a cut reply, without the part of an event, and the provider stream closes', async () => {
  const provider = openProviderStream([REASONING, 'data: {"choices":[{"ind'])
  const onCut = vi.fn<() => void>()

  const response = watchReply({
    ...NO_EMPTY_STOP,
    response: provider.response,
    endsAt: Date.now() + SOON,
    onCut,
  })

  expect(await response.text()).toBe(`${REASONING}${DEADLINE_END}`)
  expect(onCut).toHaveBeenCalledOnce()
  expect(provider.cancelled()).toBe(true)
  expect(response.headers.get('content-type')).toBe('text/event-stream')
})

test('a stream whose deadline has passed ends at once', async () => {
  const provider = openProviderStream([])
  const onCut = vi.fn<() => void>()

  const response = watchReply({
    ...NO_EMPTY_STOP,
    response: provider.response,
    endsAt: Date.now() - 1,
    onCut,
  })

  expect(await response.text()).toBe(DEADLINE_END)
  expect(onCut).toHaveBeenCalledOnce()
})

test('a stream that ends before the deadline stays as it is', async () => {
  const chunks = [REASONING, FINISH, USAGE]
  const body = new Response(chunks.join('')).body
  const onCut = vi.fn<() => void>()

  const response = watchReply({
    ...NO_EMPTY_STOP,
    response: new Response(body),
    endsAt: Date.now() + 60_000,
    onCut,
  })

  expect(await response.text()).toBe(chunks.join(''))
  expect(onCut).not.toHaveBeenCalled()
})

test('a stream with its finish reason is not cut at the deadline', async () => {
  const provider = openProviderStream([REASONING, FINISH])
  const onCut = vi.fn<() => void>()
  const response = watchReply({
    ...NO_EMPTY_STOP,
    response: provider.response,
    endsAt: Date.now() + SOON,
    onCut,
  })
  const reader = response.body?.getReader()
  const decoder = new TextDecoder()

  const first = await reader?.read()
  const second = await reader?.read()
  await new Promise((resolve) => setTimeout(resolve, SOON * 3))

  expect(decoder.decode(first?.value) + decoder.decode(second?.value)).toBe(REASONING + FINISH)
  expect(onCut).not.toHaveBeenCalled()
  expect(provider.cancelled()).toBe(false)
  await reader?.cancel()
  expect(provider.cancelled()).toBe(true)
})

test('a stream that ends after a part of an event passes that part on', async () => {
  const text = `${REASONING}data: {"choices":[`

  const response = watchReply({
    ...NO_EMPTY_STOP,
    response: new Response(text),
    endsAt: Date.now() + 60_000,
    onCut: vi.fn<() => void>(),
  })

  expect(await response.text()).toBe(text)
})

test('a provider stream whose cancel fails still ends as a cut reply', async () => {
  const body = new ReadableStream<Uint8Array>({
    cancel() {
      throw new Error('The provider stream cannot cancel.')
    },
  })

  const response = watchReply({
    ...NO_EMPTY_STOP,
    response: new Response(body),
    endsAt: Date.now() - 1,
    onCut: vi.fn<() => void>(),
  })

  expect(await response.text()).toBe(DEADLINE_END)
})

test('a failed read of the provider stream fails the stream and stops the deadline', async () => {
  const body = new ReadableStream<Uint8Array>({
    pull() {
      throw new Error('The connection to the provider was reset.')
    },
  })
  const onCut = vi.fn<() => void>()

  const response = watchReply({
    ...NO_EMPTY_STOP,
    response: new Response(body),
    endsAt: Date.now() + SOON,
    onCut,
  })

  await expect(response.text()).rejects.toThrow('The connection to the provider was reset.')
  await new Promise((resolve) => setTimeout(resolve, SOON * 3))
  expect(onCut).not.toHaveBeenCalled()
})

test('an error answer of the provider stays as it is', () => {
  const {response} = openProviderStream(['{"error":"rate limit"}'], 429)

  expect(
    watchReply({...NO_EMPTY_STOP, response, endsAt: Date.now() - 1, onCut: vi.fn<() => void>()}),
  ).toBe(response)
})

test('without a deadline the stream is not cut, and an empty stop becomes a cut reply', async () => {
  const provider = openProviderStream([REASONING, EMPTY_STOP])
  const onCut = vi.fn<() => void>()
  const onEmptyStop = vi.fn<() => void>()
  const response = watchReply({response: provider.response, onCut, isCut: true, onEmptyStop})
  const reader = response.body?.getReader()
  const decoder = new TextDecoder()

  const first = await reader?.read()
  const second = await reader?.read()
  await new Promise((resolve) => setTimeout(resolve, SOON * 3))

  expect(decoder.decode(first?.value) + decoder.decode(second?.value)).toBe(
    REASONING + EMPTY_STOP.replace('"stop"', '"length"'),
  )
  expect(onEmptyStop).toHaveBeenCalledOnce()
  expect(onCut).not.toHaveBeenCalled()
  await reader?.cancel()
})

test('an empty stop in the part of an event at the end of the stream is checked', async () => {
  const onEmptyStop = vi.fn<() => void>()

  const response = watchReply({
    response: new Response(REASONING + EMPTY_STOP.trim()),
    onCut: vi.fn<() => void>(),
    isCut: false,
    onEmptyStop,
  })

  expect(await response.text()).toBe(REASONING + EMPTY_STOP.trim())
  expect(onEmptyStop).toHaveBeenCalledOnce()
})

// The network can end a chunk in the middle of an event.
function splitProviderStream(chunks: string[]): ReadableStream<Uint8Array> {
  const rest = [...chunks]
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = rest.shift()
      if (chunk === undefined) {
        controller.close()
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 5))
      controller.enqueue(new TextEncoder().encode(chunk))
    },
  })
}

test('an event in two chunks of the provider stream passes on without a wait for the deadline', async () => {
  const text = `${REASONING}${FINISH}${USAGE}`
  const onCut = vi.fn<() => void>()

  const response = watchReply({
    ...NO_EMPTY_STOP,
    response: new Response(splitProviderStream([text.slice(0, 20), text.slice(20)])),
    endsAt: Date.now() + 60_000,
    onCut,
  })

  expect(await response.text()).toBe(text)
  expect(onCut).not.toHaveBeenCalled()
})
