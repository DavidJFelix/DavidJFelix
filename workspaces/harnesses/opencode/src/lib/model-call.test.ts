import {expect, test} from 'vitest'
import {capModelCall, continuesCutReply, MAX_OUTPUT_TOKENS} from './model-call'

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

const PROMPT = {role: 'user'}
const REPLY = {role: 'assistant'}
const TOOL_RESULT = {role: 'tool'}

test.each([
  ['the prompt', [PROMPT]],
  ['a tool result', [PROMPT, REPLY, TOOL_RESULT]],
  ['the tool result of a later reply', [PROMPT, REPLY, TOOL_RESULT, REPLY, TOOL_RESULT]],
])('a conversation that ends with %s does not continue a cut reply', (_name, messages) => {
  expect(continuesCutReply(messages)).toBe(false)
})

test.each([
  ['a reply', [PROMPT, REPLY, PROMPT]],
  ['a tool result', [PROMPT, REPLY, TOOL_RESULT, PROMPT]],
])('a user message after %s continues a cut reply', (_name, messages) => {
  expect(continuesCutReply(messages)).toBe(true)
})
