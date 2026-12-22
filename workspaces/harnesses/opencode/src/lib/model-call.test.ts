import {expect, test} from 'vitest'
import {
  answerCallOptions,
  capModelCall,
  latestReplyCut,
  MAX_OUTPUT_TOKENS,
  withAnswerNote,
} from './model-call'

test('a model call gets the caps of the tool loop', () => {
  expect(capModelCall({maxTokens: 256_000, user: 'review'})).toEqual({
    maxTokens: 32_000,
    reasoning: {effort: 'medium'},
    temperature: 1,
    topP: 0.95,
    user: 'review',
  })
})

test('a lower output limit of OpenCode stays', () => {
  expect(capModelCall({maxTokens: 4_000}).maxTokens).toBe(4_000)
})

test('a model call without an output limit gets the cap', () => {
  expect(capModelCall({}).maxTokens).toBe(MAX_OUTPUT_TOKENS)
})

test('the answer call gets the caps without reasoning', () => {
  expect(answerCallOptions({maxTokens: 256_000})).toEqual({
    maxTokens: 32_000,
    reasoning: {effort: 'none'},
    temperature: 1,
    topP: 0.95,
  })
})

const PROMPT = {role: 'user'}
const REPLY = {role: 'assistant'}
const TOOL_RESULT = {role: 'tool'}
const ANSWER_TOOL = 'submit_answer'
// OpenCode 2.5.1 sends an input excerpt after the message.
const LENGTH_MESSAGE =
  'The tool call was not executed because the output token limit (stop reason: length) was reached before you could complete the arguments.\n\nInput excerpt (first 9 of 9 characters):\n{"finding'

const failedCall = (name: string, error: {type: string; message: string}) => ({
  role: 'tool',
  content: [{type: 'tool-result', name, result: {type: 'error', value: {error, content: []}}}],
})

const LENGTH_CUT = {type: 'tool.input-incomplete', message: LENGTH_MESSAGE}

const CUT_ANSWER_CALL = failedCall(ANSWER_TOOL, LENGTH_CUT)

test.each([
  ['the prompt', [PROMPT]],
  ['a tool result', [PROMPT, REPLY, TOOL_RESULT]],
  ['the tool result of a later reply', [PROMPT, REPLY, TOOL_RESULT, REPLY, TOOL_RESULT]],
  [
    'a cut answer call of an earlier reply',
    [PROMPT, REPLY, CUT_ANSWER_CALL, PROMPT, REPLY, TOOL_RESULT],
  ],
  ['a cut call of another tool', [PROMPT, REPLY, failedCall('read_file', LENGTH_CUT)]],
  [
    'an answer call with JSON that does not parse',
    [
      PROMPT,
      REPLY,
      failedCall(ANSWER_TOOL, {
        type: 'tool.input-json',
        message: 'The tool input could not be parsed as JSON, so the call was not executed.',
      }),
    ],
  ],
  [
    'an answer call that ended early for another cause',
    [
      PROMPT,
      REPLY,
      failedCall(ANSWER_TOOL, {
        type: 'tool.input-incomplete',
        message: 'Tool call arguments were not completed and were not executed.',
      }),
    ],
  ],
  [
    'a tool result that is not an error',
    [
      PROMPT,
      REPLY,
      {
        role: 'tool',
        content: [{type: 'tool-result', name: ANSWER_TOOL, result: {type: 'text', value: 'ok'}}],
      },
    ],
  ],
])('a conversation that ends with %s has no cut reply', (_name, messages) => {
  expect(latestReplyCut(messages, ANSWER_TOOL)).toBe(false)
})

test.each([
  ['a reply', [PROMPT, REPLY, PROMPT]],
  ['a tool result', [PROMPT, REPLY, TOOL_RESULT, PROMPT]],
  ['an answer call that the length limit cut', [PROMPT, REPLY, TOOL_RESULT, CUT_ANSWER_CALL]],
])('a user message or a cut answer call after %s shows a cut reply', (_name, messages) => {
  expect(latestReplyCut(messages, ANSWER_TOOL)).toBe(true)
})

test('a request without an answer tool has no cut answer call', () => {
  expect(latestReplyCut([PROMPT, REPLY, CUT_ANSWER_CALL])).toBe(false)
})

const NOTE = {role: 'user', content: [{type: 'text', text: 'Call submit_answer now.'}]}

test('the note takes the place of the user message that asks the model to go on', () => {
  expect(withAnswerNote([PROMPT, REPLY, PROMPT], 'Call submit_answer now.')).toEqual([
    PROMPT,
    REPLY,
    NOTE,
  ])
})

test('the note comes after the tool result of a cut answer call', () => {
  expect(withAnswerNote([PROMPT, REPLY, CUT_ANSWER_CALL], 'Call submit_answer now.')).toEqual([
    PROMPT,
    REPLY,
    CUT_ANSWER_CALL,
    NOTE,
  ])
})
