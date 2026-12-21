// Async iteration of a stream is Baseline only since Safari 27 (2026-09), newer than the
// Vite build target (Baseline widely available), so older browsers read the stream by hand.
export async function* streamChunks<T>(stream: ReadableStream<T>): AsyncGenerator<T> {
  if (typeof stream[Symbol.asyncIterator] === 'function') {
    yield* stream
    return
  }
  const reader = stream.getReader()
  let finished = false
  try {
    // oxlint-disable-next-line eslint/no-await-in-loop -- a stream gives each chunk only after the last
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      yield chunk.value
    }
    finished = true
  } finally {
    // Like the native iterator, a reader that stops early cancels the stream.
    if (!finished) {
      await reader.cancel().catch(() => {})
    }
    reader.releaseLock()
  }
}
