import {expect, test, vi} from 'vitest'
import {FINDINGS_ANSWER_SHAPE} from './findings'
import {
  type Chat,
  type ChatReply,
  MAX_ANSWER_TOKENS,
  OpenRouterError,
  type ToolCall,
} from './openrouter'
import type {ReviewToolCall, ReviewTools, ToolOutput} from './review-tools'
import {createToolLoop, MAX_TOOL_ROUNDS, SUBMIT_ANSWER_TOOL} from './tool-loop'

const usage = {promptTokens: 10, completionTokens: 5, costUsd: 0.01}

const answer = (content: string): ChatReply => ({content, toolCalls: [], usage})

const callTools = (...calls: ToolCall[]): ChatReply => ({content: '', toolCalls: calls, usage})

const readCall = (id: string, path: string): ToolCall => ({
  id,
  name: 'read_file',
  arguments: JSON.stringify({path}),
})

const fakeTools = (run: (call: ReviewToolCall) => ToolOutput = readOutput): ReviewTools => ({
  definitions: [{name: 'read_file', description: 'Reads', parameters: {type: 'object'}}],
  run: vi.fn<ReviewTools['run']>(async (call) => run(call)),
})

function readOutput(call: ReviewToolCall): ToolOutput {
  const {path} = JSON.parse(call.arguments)
  return {content: `text of ${path}`, read: {path, sha: `sha-${path}`}}
}

const params = {model: 'vendor/model', system: 'system', prompt: 'chunk'}

const ANSWER_NOW_NOTE =
  'The other tools are off now. Call submit_answer with the JSON answer that the instructions give. Leave out each finding that you could not check.'

const submitAnswer = (id: string, answerJson: string): ToolCall => ({
  id,
  name: SUBMIT_ANSWER_TOOL.name,
  arguments: answerJson,
})

test('the tool loop makes one call without tools', async () => {
  const chat = vi.fn<Chat>(async () => answer('{"findings": []}'))

  const result = await createToolLoop({chat})(params)

  expect(result).toEqual({text: '{"findings": []}', usage, reads: []})
  expect(chat).toHaveBeenCalledWith({
    model: 'vendor/model',
    eventFields: {round: 0},
    messages: [
      {role: 'system', content: 'system'},
      {role: 'user', content: 'chunk'},
    ],
  })
})

test('the tool loop runs the tool calls, sends the results back, and records each path once', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce(callTools(readCall('1', 'a.ts'), readCall('2', 'b.ts')))
    .mockResolvedValueOnce(callTools(readCall('3', 'a.ts')))
    .mockResolvedValueOnce(answer('{"findings": []}'))
  const tools = fakeTools()

  const result = await createToolLoop({chat})({...params, tools})

  expect(result).toEqual({
    text: '{"findings": []}',
    usage: {promptTokens: 30, completionTokens: 15, costUsd: 0.03},
    reads: [
      {path: 'a.ts', sha: 'sha-a.ts'},
      {path: 'b.ts', sha: 'sha-b.ts'},
    ],
  })
  const lastRequest = chat.mock.calls[2][0]
  expect(lastRequest.toolChoice).toBe('auto')
  expect(lastRequest.tools).toEqual([...tools.definitions, SUBMIT_ANSWER_TOOL])
  expect(lastRequest.messages.slice(2)).toEqual([
    {
      role: 'assistant',
      content: '',
      toolCalls: [readCall('1', 'a.ts'), readCall('2', 'b.ts')],
    },
    {role: 'tool', toolCallId: '1', content: 'text of a.ts'},
    {role: 'tool', toolCallId: '2', content: 'text of b.ts'},
    {role: 'assistant', content: '', toolCalls: [readCall('3', 'a.ts')]},
    {role: 'tool', toolCallId: '3', content: 'text of a.ts'},
  ])
})

test('the tool loop sends the reasoning of a tool call reply back in the next request', async () => {
  const reasoning = {text: 'I should read a.ts'}
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce({...callTools(readCall('1', 'a.ts')), reasoning})
    .mockResolvedValueOnce(answer('{"findings": []}'))

  await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(chat.mock.calls[1][0].messages.at(-2)).toEqual({
    role: 'assistant',
    content: '',
    toolCalls: [readCall('1', 'a.ts')],
    reasoning,
  })
})

test('the tool loop asks for an answer without tools at the end of the last tool result', async () => {
  const chat = vi.fn<Chat>(async () => callTools(readCall('1', 'a.ts')))
  const tools = fakeTools()

  const result = await createToolLoop({chat})({...params, tools})

  expect(chat).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS + 1)
  expect(chat.mock.calls.at(-1)?.[0].toolChoice).toBe('required')
  expect(chat.mock.calls.at(-1)?.[0].tools).toEqual([SUBMIT_ANSWER_TOOL])
  expect(chat.mock.calls.at(-1)?.[0].messages.at(-1)).toEqual({
    role: 'tool',
    toolCallId: '1',
    content: `text of a.ts\n\n${ANSWER_NOW_NOTE}`,
  })
  expect(result).toEqual({
    error: new OpenRouterError(
      'Empty answer: tool calls after the tools were off: 1, 5 output tokens',
      false,
    ),
    usage: {promptTokens: 50, completionTokens: 25, costUsd: 0.05},
  })
  expect(tools.run).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS)
})

test('the tool loop runs at most six calls in one round', async () => {
  const calls = Array.from({length: 8}, (_, index) => readCall(String(index), `${index}.ts`))
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce(callTools(...calls))
    .mockResolvedValueOnce(answer('{}'))
  const tools = fakeTools()

  await createToolLoop({chat})({...params, tools})

  expect(tools.run).toHaveBeenCalledTimes(6)
  expect(chat.mock.calls[1][0].messages.at(-1)).toEqual({
    role: 'tool',
    toolCallId: '7',
    content: 'Not run: too many tool calls in one turn.',
  })
})

test('the tool loop cuts tool output past its budget and then asks for an answer', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce(callTools(readCall('1', 'a.ts'), readCall('2', 'b.ts')))
    .mockResolvedValueOnce(answer('{}'))
  const tools = fakeTools((call) => ({...readOutput(call), content: 'x'.repeat(30_000)}))

  const result = await createToolLoop({chat})({...params, tools})

  expect(chat.mock.calls[1][0].messages.at(-1)).toEqual({
    role: 'tool',
    toolCallId: '2',
    content: `${'x'.repeat(18_000)}\n(Cut: the tool output limit for this review is used up. Answer with what you have.)\n\n${ANSWER_NOW_NOTE}`,
  })
  expect(chat.mock.calls[1][0].toolChoice).toBe('required')
  // A cut read still counts: the answer may depend on the part the model saw.
  expect(result).toMatchObject({reads: [{path: 'a.ts'}, {path: 'b.ts'}]})
})

test('the tool loop does not cut tool output between the halves of a surrogate pair', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce(callTools(readCall('1', 'a.ts'), readCall('2', 'b.ts')))
    .mockResolvedValueOnce(answer('{}'))
  const tools = fakeTools((call) => ({
    ...readOutput(call),
    content:
      call.arguments === JSON.stringify({path: 'a.ts'}) ? 'x'.repeat(47_997) : '\u{1f600}\u{1f600}',
  }))

  await createToolLoop({chat})({...params, tools})

  expect(chat.mock.calls[1][0].messages.at(-1)?.content).toBe(
    `\u{1f600}\n(Cut: the tool output limit for this review is used up. Answer with what you have.)\n\n${ANSWER_NOW_NOTE}`,
  )
})

test('the tool loop gives no output to calls after the budget is used up', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce(callTools(readCall('1', 'a.ts'), readCall('2', 'b.ts')))
    .mockResolvedValueOnce(answer('{}'))
  const tools = fakeTools((call) => ({...readOutput(call), content: 'x'.repeat(50_000)}))

  await createToolLoop({chat})({...params, tools})

  expect(chat.mock.calls[1][0].messages.at(-1)?.content).toBe(
    `\n(Cut: the tool output limit for this review is used up. Answer with what you have.)\n\n${ANSWER_NOW_NOTE}`,
  )
})

test('the tool loop keeps no read for a call that looked nothing up', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce(callTools({id: '1', name: 'read_file', arguments: '{'}))
    .mockResolvedValueOnce(answer('{}'))
  const tools = fakeTools(() => ({content: 'Invalid arguments for read_file'}))

  expect(await createToolLoop({chat})({...params, tools})).toMatchObject({reads: []})
})

test('the tool loop stops and keeps the billed usage when a later model call fails', async () => {
  const failure = new Error('OpenRouter returned 400')
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce(callTools(readCall('1', 'a.ts')))
    .mockRejectedValueOnce(failure)

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(result).toEqual({error: failure, usage})
})

test('the tool loop stops and keeps the billed usage when a tool fails', async () => {
  const failure = new Error('GitHub returned 403')
  const chat = vi.fn<Chat>(async () => callTools(readCall('1', 'a.ts')))
  const tools: ReviewTools = {...fakeTools(), run: async () => Promise.reject(failure)}

  const result = await createToolLoop({chat})({...params, tools})

  expect(result).toEqual({error: failure, usage})
  expect(chat).toHaveBeenCalledTimes(1)
})

test('the tool loop fails when the token limit also cuts the answer without reasoning', async () => {
  const chat = vi.fn<Chat>(async () => ({...answer(''), finishReason: 'length'}))

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(result).toEqual({
    error: new OpenRouterError('Empty answer: finish reason length, 5 output tokens', false),
    usage: {promptTokens: 20, completionTokens: 10, costUsd: 0.02},
  })
  expect(chat).toHaveBeenCalledTimes(2)
})

test('the tool loop asks for the answer without reasoning after the token limit cuts a reply, with the files read so far', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce(callTools(readCall('1', 'a.ts')))
    .mockResolvedValueOnce({...answer(''), finishReason: 'length'})
    .mockResolvedValueOnce(callTools(submitAnswer('2', '{"findings": []}')))

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(result).toEqual({
    text: '{"findings": []}',
    usage: {promptTokens: 30, completionTokens: 15, costUsd: 0.03},
    reads: [{path: 'a.ts', sha: 'sha-a.ts'}],
  })
  const [cut, withoutReasoning] = chat.mock.calls.slice(1).map(([request]) => request)
  expect(withoutReasoning).toEqual({
    model: 'vendor/model',
    eventFields: {round: 1},
    reasoning: 'off',
    messages: [
      ...cut.messages.slice(0, -1),
      {role: 'tool', toolCallId: '1', content: `text of a.ts\n\n${ANSWER_NOW_NOTE}`},
    ],
    tools: [SUBMIT_ANSWER_TOOL],
    toolChoice: 'required',
  })
})

test('the tool loop asks for the answer without reasoning and without tools when the review has no tools', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce({...answer(''), finishReason: 'length'})
    .mockResolvedValueOnce(answer('{"findings": []}'))

  const result = await createToolLoop({chat})(params)

  expect(result).toMatchObject({text: '{"findings": []}'})
  expect(chat.mock.calls[1][0]).toEqual({...chat.mock.calls[0][0], reasoning: 'off'})
})

test('the tool loop keeps the billed usage when the call without reasoning fails', async () => {
  const failure = new Error('OpenRouter returned 400')
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce({...answer(''), finishReason: 'length'})
    .mockRejectedValueOnce(failure)

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(result).toEqual({error: failure, usage})
})

test('the tool loop fails an empty answer without reasoning', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce({...answer(''), finishReason: 'length'})
    .mockResolvedValueOnce({...answer(''), finishReason: 'stop'})

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(result).toEqual({
    error: new OpenRouterError('Empty answer: finish reason stop, 5 output tokens', false),
    usage: {promptTokens: 20, completionTokens: 10, costUsd: 0.02},
  })
})

test('the tool loop does not ask again after an empty answer that stopped for another reason', async () => {
  const chat = vi.fn<Chat>(async () => ({...answer(''), finishReason: 'stop'}))

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(result).toEqual({
    error: new OpenRouterError('Empty answer: finish reason stop, 5 output tokens', false),
    usage,
  })
  expect(chat).toHaveBeenCalledTimes(1)
})

test('the tool loop tells the logs the round of each model call', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce(callTools(readCall('1', 'a.ts')))
    .mockResolvedValueOnce({...answer(''), finishReason: 'length'})
    .mockResolvedValueOnce(answer('{"findings": []}'))

  await createToolLoop({chat})({...params, tools: fakeTools(), eventFields: {reviewer: 'security'}})

  expect(chat.mock.calls.map(([request]) => request.eventFields)).toEqual([
    {reviewer: 'security', round: 0},
    {reviewer: 'security', round: 1},
    {reviewer: 'security', round: 1},
  ])
})

test('the tool loop takes the arguments of a submit_answer call as the answer', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce(callTools(readCall('1', 'a.ts')))
    .mockResolvedValueOnce(callTools(readCall('2', 'b.ts'), submitAnswer('3', '{"findings": []}')))
  const tools = fakeTools()

  const result = await createToolLoop({chat})({...params, tools})

  expect(result).toEqual({
    text: '{"findings": []}',
    usage: {promptTokens: 20, completionTokens: 10, costUsd: 0.02},
    reads: [{path: 'a.ts', sha: 'sha-a.ts'}],
  })
  expect(tools.run).toHaveBeenCalledTimes(1)
})

test('the tool loop takes a submit_answer call on the last round as the answer', async () => {
  const chat = vi.fn<Chat>(async (request) =>
    request.toolChoice === 'required'
      ? callTools(submitAnswer('9', '{"findings": []}'))
      : callTools(readCall('1', 'a.ts')),
  )

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(chat).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS + 1)
  expect(result).toMatchObject({text: '{"findings": []}'})
})

test('the tool loop takes a text answer on the last round when the provider does not force the tool call', async () => {
  const chat = vi.fn<Chat>(async (request) =>
    request.toolChoice === 'required'
      ? answer('{"findings": []}')
      : callTools(readCall('1', 'a.ts')),
  )

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(result).toMatchObject({text: '{"findings": []}'})
})

test('the tool loop takes the text answer when submit_answer has empty arguments', async () => {
  const chat = vi.fn<Chat>(async () => ({
    ...answer('{"findings": []}'),
    toolCalls: [submitAnswer('1', '')],
  }))

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(result).toMatchObject({text: '{"findings": []}'})
})

test('the tool loop takes the text answer when submit_answer has an empty object', async () => {
  const chat = vi.fn<Chat>(async () => ({
    ...answer('{"findings": []}'),
    toolCalls: [submitAnswer('1', ' { } ')],
  }))

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(result).toMatchObject({text: '{"findings": []}'})
})

test('the tool loop asks again with the tools off when submit_answer has no answer', async () => {
  const reasoning = {text: 'One finding at line 165.'}
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce({
      ...callTools(readCall('1', 'a.ts'), submitAnswer('2', '')),
      reasoning,
    })
    .mockResolvedValueOnce(callTools(submitAnswer('3', '{"findings": []}')))
  const tools = fakeTools()

  const result = await createToolLoop({chat})({...params, tools})

  expect(result).toEqual({
    text: '{"findings": []}',
    usage: {promptTokens: 20, completionTokens: 10, costUsd: 0.02},
    reads: [],
  })
  expect(tools.run).not.toHaveBeenCalled()
  const retry = chat.mock.calls[1][0]
  expect(retry.toolChoice).toBe('required')
  expect(retry.tools).toEqual([SUBMIT_ANSWER_TOOL])
  expect(retry.eventFields).toEqual({round: 1})
  expect(retry.messages.slice(2)).toEqual([
    {
      role: 'assistant',
      content: '',
      toolCalls: [readCall('1', 'a.ts'), submitAnswer('2', '')],
      reasoning,
    },
    {role: 'tool', toolCallId: '1', content: 'Not run: submit_answer was in the same turn.'},
    {
      role: 'tool',
      toolCallId: '2',
      content: `Not submitted: the submit_answer call had no answer in its arguments.\n\n${ANSWER_NOW_NOTE}`,
    },
  ])
})

test('the tool loop asks again when submit_answer has an empty object and the text has no JSON answer', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce({
      ...answer('I found no problems.'),
      toolCalls: [submitAnswer('1', '{}')],
    })
    .mockResolvedValueOnce(callTools(submitAnswer('2', '{"findings": []}')))

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(chat).toHaveBeenCalledTimes(2)
  expect(result).toMatchObject({text: '{"findings": []}'})
})

test('the tool loop asks again for a missing answer only once', async () => {
  const chat = vi.fn<Chat>(async () => callTools(submitAnswer('1', '{}')))

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(chat).toHaveBeenCalledTimes(2)
  expect(result).toEqual({
    text: '{}',
    usage: {promptTokens: 20, completionTokens: 10, costUsd: 0.02},
    reads: [],
  })
})

test('the tool loop asks again after the last round when submit_answer has no answer', async () => {
  const replies = [
    ...Array.from({length: MAX_TOOL_ROUNDS}, () => callTools(readCall('1', 'a.ts'))),
    callTools(submitAnswer('2', '')),
    callTools(submitAnswer('3', '{"findings": []}')),
  ]
  const chat = replies.reduce((mock, reply) => mock.mockResolvedValueOnce(reply), vi.fn<Chat>())

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(chat).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS + 2)
  expect(chat.mock.calls.at(-1)?.[0].toolChoice).toBe('required')
  expect(result).toMatchObject({text: '{"findings": []}'})
})

test('the tool loop takes the submit_answer arguments over a JSON answer in the text', async () => {
  const chat = vi.fn<Chat>(async () => ({
    ...answer('{"findings": []}'),
    toolCalls: [submitAnswer('1', '{"findings": [{"title": "A"}]}')],
  }))

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(result).toMatchObject({text: '{"findings": [{"title": "A"}]}'})
})

test('the tool loop asks again without reasoning when the token limit cuts a submit_answer call', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce({
      ...callTools(submitAnswer('1', '{"findings": [{"sev')),
      finishReason: 'length',
    })
    .mockResolvedValueOnce(callTools(submitAnswer('2', '{"findings": []}')))

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(chat).toHaveBeenCalledTimes(2)
  expect(chat.mock.calls[1][0].reasoning).toBe('off')
  expect(result).toMatchObject({text: '{"findings": []}'})
})

test('the tool loop asks again without reasoning when a reply at the token cap has finish reason tool_calls', async () => {
  const cutOnPullRequest1330 = submitAnswer(
    '1',
    '{"findings": "[{\\"severity\\": \\"low\\", \\"title\\": \\"Client-supplied X-"}',
  )
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce({
      ...callTools(cutOnPullRequest1330),
      finishReason: 'tool_calls',
      usage: {...usage, completionTokens: MAX_ANSWER_TOKENS},
    })
    .mockResolvedValueOnce(callTools(submitAnswer('2', '{"findings": []}')))

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(chat).toHaveBeenCalledTimes(2)
  expect(chat.mock.calls[1][0]).toMatchObject({reasoning: 'off', toolChoice: 'required'})
  expect(result).toMatchObject({text: '{"findings": []}'})
})

test('the tool loop fails an answer without reasoning that also reaches the token cap', async () => {
  const chat = vi.fn<Chat>(async () => ({
    ...callTools(submitAnswer('1', '{"findings": [')),
    finishReason: 'tool_calls',
    usage: {...usage, completionTokens: MAX_ANSWER_TOKENS},
  }))

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(chat).toHaveBeenCalledTimes(2)
  expect(result).toMatchObject({
    error: new OpenRouterError(
      `Answer cut at the output token limit: ${MAX_ANSWER_TOKENS} output tokens`,
      false,
    ),
  })
})

test('the tool loop fails a submit_answer call that the token limit also cuts without reasoning', async () => {
  const chat = vi.fn<Chat>(async () => ({
    ...callTools(submitAnswer('1', '{"findings": [')),
    finishReason: 'length',
  }))

  const result = await createToolLoop({chat})({...params, tools: fakeTools()})

  expect(result).toEqual({
    error: new OpenRouterError('Answer cut at the output token limit: 5 output tokens', false),
    usage: {promptTokens: 20, completionTokens: 10, costUsd: 0.02},
  })
})

test('the tool loop keeps the open schema of submit_answer when the ask has an answer shape', async () => {
  const chat = vi.fn<Chat>(async () => callTools(readCall('1', 'a.ts')))

  await createToolLoop({chat})({...params, tools: fakeTools(), answerShape: FINDINGS_ANSWER_SHAPE})

  expect(chat.mock.calls.at(-1)?.[0].tools).toEqual([SUBMIT_ANSWER_TOOL])
  expect(JSON.stringify(chat.mock.calls)).not.toContain('modelParameters')
})
