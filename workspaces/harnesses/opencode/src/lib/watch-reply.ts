import {type EmptyStopCheckParams, emptyStopCheck} from './empty-stop'

// OpenCode 2.5.1 sends an aborted or broken stream to a retry or fails the
// step. It reads this end as a reply that the length limit cut, so the answer
// call follows. Its OpenRouter plugin makes a reply in the same way.
export const DEADLINE_END = `data: {"choices":[{"index":0,"delta":{},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n`

const EVENT_END = /\r?\n\r?\n/g

const FINISH_REASON = /"finish_reason":\s*"/

function completeEventsLength(text: string): number {
  const ends = [...text.matchAll(EVENT_END)]
  const last = ends.at(-1)
  return last === undefined ? 0 : last.index + last[0].length
}

export interface WatchReplyParams extends EmptyStopCheckParams {
  response: Response
  // Epoch milliseconds. Without it, the watch does not cut the stream.
  endsAt?: number
  onCut: () => void
}

// Passes the stream through one complete event at a time, through the empty
// stop check. At the deadline it stops the read of the provider stream and
// ends the stream with `DEADLINE_END`. A stream that has its finish reason is
// not cut at the deadline.
export function watchReply({
  response,
  endsAt,
  onCut,
  isCut,
  onEmptyStop,
}: WatchReplyParams): Response {
  const upstream = response.body
  if (upstream === null || !response.ok) {
    return response
  }
  const checkEvents = emptyStopCheck({isCut, onEmptyStop})
  const reader = upstream.getReader()
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let pending = ''
  let isFinished = false
  let isClosed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const pullEvents = async (
    controller: ReadableStreamDefaultController<Uint8Array>,
  ): Promise<void> => {
    const read = await reader.read().catch((error: unknown) => ({error}))
    if (isClosed) {
      return
    }
    if ('error' in read) {
      isClosed = true
      clearTimeout(timer)
      controller.error(read.error)
      return
    }
    const {done, value} = read
    if (done) {
      isClosed = true
      clearTimeout(timer)
      const rest = pending + decoder.decode()
      if (rest !== '') {
        controller.enqueue(encoder.encode(checkEvents(rest)))
      }
      controller.close()
      return
    }
    pending += decoder.decode(value, {stream: true})
    const end = completeEventsLength(pending)
    // The stream does not pull again after a pull that enqueues nothing. Then
    // the read of OpenCode waits until the deadline or the time limit of the
    // caller.
    if (end === 0) {
      await pullEvents(controller)
      return
    }
    const events = checkEvents(pending.slice(0, end))
    pending = pending.slice(end)
    isFinished ||= FINISH_REASON.test(events)
    controller.enqueue(encoder.encode(events))
  }
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (endsAt === undefined) {
        return
      }
      timer = setTimeout(
        () => {
          if (isFinished || isClosed) {
            return
          }
          isClosed = true
          onCut()
          controller.enqueue(encoder.encode(DEADLINE_END))
          controller.close()
          void reader.cancel('The deadline of the request passed.').catch(() => undefined)
        },
        Math.max(0, endsAt - Date.now()),
      )
    },
    pull: pullEvents,
    cancel(reason) {
      isClosed = true
      clearTimeout(timer)
      return reader.cancel(reason)
    },
  })
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}
