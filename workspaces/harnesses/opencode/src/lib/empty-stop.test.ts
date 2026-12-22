import {expect, test, vi} from 'vitest'
import {emptyStopCheck} from './empty-stop'

const event = (choice: object, fields: object = {}) =>
  `data: ${JSON.stringify({id: 'gen-1', choices: [{index: 0, ...choice}], ...fields})}\n\n`

const REASONING = event({delta: {content: '', reasoning: 'Let me check the'}, finish_reason: null})

const STOP = event({delta: {}, finish_reason: 'stop', native_finish_reason: 'stop'})

const CUT = event({delta: {}, finish_reason: 'length', native_finish_reason: 'stop'})

const USAGE = 'data: {"choices":[],"usage":{"completion_tokens":677}}\n\ndata: [DONE]\n\n'

const TOOL_CALL = event({
  delta: {tool_calls: [{index: 0, id: 'call_1', function: {name: 'read_file', arguments: ''}}]},
  finish_reason: null,
})

test('a stop after reasoning only becomes a cut reply', () => {
  const onEmptyStop = vi.fn<() => void>()
  const check = emptyStopCheck({isCut: true, onEmptyStop})

  const events = [REASONING, STOP, USAGE].map(check)

  expect(events).toEqual([REASONING, CUT, USAGE])
  expect(onEmptyStop).toHaveBeenCalledOnce()
})

test('without the cut, an empty stop stays as it is and is still reported', () => {
  const onEmptyStop = vi.fn<() => void>()
  const check = emptyStopCheck({isCut: false, onEmptyStop})

  expect(check(REASONING + STOP)).toBe(REASONING + STOP)
  expect(onEmptyStop).toHaveBeenCalledOnce()
})

test('text that is only white space is no answer', () => {
  const check = emptyStopCheck({isCut: true, onEmptyStop: vi.fn<() => void>()})

  expect(check(event({delta: {content: ' \n'}, finish_reason: null}) + STOP)).toContain(CUT)
})

test.each([
  ['text', event({delta: {content: 'No findings.'}, finish_reason: null}) + STOP],
  ['text in the event of the finish', event({delta: {content: 'ok'}, finish_reason: 'stop'})],
  ['a tool call', TOOL_CALL + STOP],
  ['the finish reason tool_calls', event({delta: {}, finish_reason: 'tool_calls'})],
  ['the finish reason length', CUT],
])('a reply with %s stays as it is', (_name, events) => {
  const onEmptyStop = vi.fn<() => void>()
  const check = emptyStopCheck({isCut: true, onEmptyStop})

  expect(check(REASONING + events)).toBe(REASONING + events)
  expect(onEmptyStop).not.toHaveBeenCalled()
})

test('only the first finish counts', () => {
  const onEmptyStop = vi.fn<() => void>()
  const check = emptyStopCheck({isCut: true, onEmptyStop})

  expect(check(TOOL_CALL + STOP + STOP)).toBe(TOOL_CALL + STOP + STOP)
  expect(onEmptyStop).not.toHaveBeenCalled()
})

test('the cut keeps the line ends, the other fields and the other choices', () => {
  const check = emptyStopCheck({isCut: true, onEmptyStop: vi.fn<() => void>()})
  const chunk = {id: 'gen-1', choices: [{index: 0, finish_reason: 'stop'}, {index: 1}]}

  expect(check(`data:${JSON.stringify(chunk)}\r\n\r\n`)).toBe(
    `data: {"id":"gen-1","choices":[{"index":0,"finish_reason":"length"},{"index":1}]}\r\n\r\n`,
  )
})

test('lines that are not a chunk with a choice pass through', () => {
  const onEmptyStop = vi.fn<() => void>()
  const check = emptyStopCheck({isCut: true, onEmptyStop})
  const lines = ': OPENROUTER PROCESSING\n\ndata: {"id":\n\ndata: [1]\n\ndata: {}\n\n'

  expect(check(lines + USAGE)).toBe(lines + USAGE)
  expect(onEmptyStop).not.toHaveBeenCalled()
})
