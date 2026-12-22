import {expect, test} from 'vitest'

import {streamChunks} from './stream-chunks'

const streamOf = (chunks: ReadonlyArray<string>) =>
  new ReadableStream<string>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk)
      }
      controller.close()
    },
  })

test('streamChunks yields every chunk in order', async () => {
  expect(await Array.fromAsync(streamChunks(streamOf(['a', 'b', 'c'])))).toEqual(['a', 'b', 'c'])
})

test('streamChunks reads by hand where streams are not async iterable', async () => {
  const stream = streamOf(['a', 'b'])
  Object.defineProperty(stream, Symbol.asyncIterator, {value: undefined})
  expect(await Array.fromAsync(streamChunks(stream))).toEqual(['a', 'b'])
  expect(stream.locked).toBe(false)
})

test('streamChunks cancels the stream when the reader stops early where streams are not async iterable', async () => {
  let cancelled = false
  const stream = new ReadableStream<string>({
    pull(controller) {
      controller.enqueue('a')
    },
    cancel() {
      cancelled = true
    },
  })
  Object.defineProperty(stream, Symbol.asyncIterator, {value: undefined})
  for await (const chunk of streamChunks(stream)) {
    expect(chunk).toBe('a')
    break
  }
  expect(cancelled).toBe(true)
  expect(stream.locked).toBe(false)
})

test('streamChunks keeps the reader error when the cancel of a manual read fails', async () => {
  const failure = new Error('viewer rejected the chunk')
  const stream = new ReadableStream<string>({
    pull(controller) {
      controller.enqueue('a')
    },
    cancel() {
      throw new Error('cancel failed')
    },
  })
  Object.defineProperty(stream, Symbol.asyncIterator, {value: undefined})
  const readAll = async () => {
    for await (const chunk of streamChunks(stream)) {
      expect(chunk).toBe('a')
      throw failure
    }
  }
  await expect(readAll()).rejects.toBe(failure)
})
