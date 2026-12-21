import {expect, test} from 'vitest'
import {
  countToolCalls,
  cutReason,
  emptyStopReason,
  runError,
  summarizeUsage,
} from './review-agent-answer'

test('adds the usage of each model call of one answer', () => {
  const usage = summarizeUsage([
    {type: 'user'},
    {
      type: 'assistant',
      tokens: {input: 1000, output: 20, reasoning: 5, cache: {read: 200, write: 0}},
      cost: 0.001,
    },
    {
      type: 'assistant',
      tokens: {input: 1500, output: 40, reasoning: 10, cache: {read: 1000, write: 0}},
      cost: 0.002,
    },
    {type: 'idle'},
  ])

  expect(usage).toEqual({
    inputTokens: 2500,
    outputTokens: 60,
    reasoningTokens: 15,
    cachedInputTokens: 1200,
    costUsd: 0.003,
  })
})

test('reports no usage for a transcript without a model call', () => {
  expect(summarizeUsage([{type: 'user'}, {type: 'idle'}])).toEqual({
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cachedInputTokens: 0,
    costUsd: 0,
  })
})

test('counts a model call that has tokens and no cost', () => {
  const usage = summarizeUsage([
    {type: 'assistant', tokens: {input: 10, output: 2, reasoning: 0, cache: {read: 0, write: 0}}},
  ])

  expect(usage).toMatchObject({inputTokens: 10, outputTokens: 2, costUsd: 0})
})

test('counts the tool calls of all the model calls of one answer', () => {
  const toolCalls = countToolCalls([
    {type: 'user'},
    {type: 'assistant', content: [{type: 'text'}, {type: 'tool'}, {type: 'tool'}]},
    {type: 'assistant', content: [{type: 'tool'}]},
    {type: 'assistant', content: [{type: 'text'}]},
    {type: 'idle'},
  ])

  expect(toolCalls).toBe(3)
})

test('the error of a failed run is on its idle message', () => {
  const error = runError([
    {type: 'model-switched'},
    {type: 'user'},
    {type: 'idle', error: {message: 'Model unavailable: openrouter/vendor/unknown'}},
  ])

  expect(error).toBe('Model unavailable: openrouter/vendor/unknown')
})

test('a run that answered has no error', () => {
  expect(runError([{type: 'user'}, {type: 'assistant'}, {type: 'idle'}])).toBeUndefined()
})

const tokens = (output: number, reasoning: number) => ({
  input: 1000,
  output,
  reasoning,
  cache: {read: 0, write: 0},
})

test('the reason of a cut gives the output tokens of the last reply that the length limit cut', () => {
  const messages = [
    {type: 'user'},
    {type: 'assistant', finish: 'tool-calls', tokens: tokens(40, 900)},
    {type: 'assistant', finish: 'length', tokens: tokens(12, 15_835)},
    {type: 'idle'},
  ]

  expect(cutReason({messages, isAnswerCall: false})).toBe(
    'The provider cut the model reply after 15847 output tokens (finish reason length).',
  )
})

test('the reason names the answer call when the provider cut it', () => {
  const messages = [
    {type: 'assistant', finish: 'length', tokens: tokens(0, 32_000)},
    {type: 'assistant', finish: 'length', tokens: tokens(31_990, 0)},
  ]

  expect(cutReason({messages, isAnswerCall: true})).toBe(
    'The provider cut the answer call without reasoning after 31990 output tokens (finish reason length).',
  )
})

test('the reason of a cut without a cut reply in the transcript gives no count', () => {
  expect(cutReason({messages: [{type: 'user'}], isAnswerCall: false})).toBe(
    'The provider cut the model reply (finish reason length).',
  )
})

test('the reason of an empty answer call gives its finish reason and its output tokens', () => {
  const messages = [
    {type: 'assistant', finish: 'stop', tokens: tokens(0, 677)},
    {type: 'assistant', finish: 'length', tokens: tokens(0, 677)},
    {type: 'assistant', finish: 'stop', tokens: tokens(3, 0)},
  ]

  expect(emptyStopReason(messages)).toBe(
    'The answer call without reasoning gave no answer (finish reason stop, no text and no tool call, 3 output tokens).',
  )
})

test('the reason of an empty answer call without its reply in the transcript gives no count', () => {
  expect(emptyStopReason([{type: 'idle'}])).toBe(
    'The answer call without reasoning gave no answer (finish reason stop, no text and no tool call).',
  )
})
