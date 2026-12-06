import {assert, expect, test, vi} from 'vitest'
import {isRetryable} from './ask-model'
import {NO_USAGE} from './openrouter'
import {createReviewAgentAsk, type ReviewAgent, ReviewAgentError} from './review-agent'
import type {ReviewToolCall, ReviewTools, ToolOutput} from './review-tools'
import {
  CUT_NOTE,
  MAX_TOOL_CALLS_PER_ROUND,
  MAX_TOOL_OUTPUT_CHARS,
  MAX_TOOL_ROUNDS,
} from './tool-loop'
import type {LogWideEvent} from './wide-event'

const answer = {
  status: 'done',
  text: '{"findings": []}',
  model: 'vendor/agent-model',
  toolCalls: 0,
  inputTokens: 100,
  outputTokens: 20,
  reasoningTokens: 5,
  cachedInputTokens: 30,
  costUsd: 0.001,
}
const usage = {promptTokens: 130, completionTokens: 25, costUsd: 0.001}
const params = {model: 'vendor/model', system: 'system', prompt: 'chunk'}
const sharedFields = {runId: 'review-run', step: 1, attempt: 1}

const readCall = (path: string): ReviewToolCall => ({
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

const answering = (value: unknown = answer) => ({
  ask: vi.fn<ReviewAgent['ask']>(async () => value),
})

// Runs the calls through the callback of the request at the same time, as the
// harness can, and then answers.
function callingTools(...calls: ReviewToolCall[]) {
  const results: {content: string}[] = []
  const agent = {
    ask: vi.fn<ReviewAgent['ask']>(async ({runTool}) => {
      assert.isDefined(runTool)
      results.push(...(await Promise.all(calls.map(runTool))))
      return {...answer, toolCalls: calls.length}
    }),
  }
  return {agent, results}
}

const ask = (agent: ReviewAgent, log: LogWideEvent = vi.fn<LogWideEvent>()) =>
  createReviewAgentAsk({agent, log, sharedFields})

test('createReviewAgentAsk sends the tools with a callback and a step limit, and counts cached input and reasoning in the usage', async () => {
  const agent = answering()
  const tools = fakeTools()

  const result = await ask(agent)({...params, tools})

  expect(agent.ask).toHaveBeenCalledExactlyOnceWith({
    ...params,
    tools: tools.definitions,
    runTool: expect.any(Function),
    maxSteps: MAX_TOOL_ROUNDS + 1,
  })
  expect(result).toEqual({text: answer.text, usage, reads: []})
})

test('createReviewAgentAsk sends no tools, callback, or step limit for a review without tools', async () => {
  const agent = answering()

  await ask(agent)(params)

  expect(agent.ask).toHaveBeenCalledExactlyOnceWith(params)
})

test('createReviewAgentAsk runs each tool call here, sends back only the content, and records each path once', async () => {
  const {agent, results} = callingTools(readCall('a.ts'), readCall('a.ts'), readCall('b.ts'))

  const result = await ask(agent)({...params, tools: fakeTools()})

  expect(results).toEqual([
    {content: 'text of a.ts'},
    {content: 'text of a.ts'},
    {content: 'text of b.ts'},
  ])
  expect(result).toMatchObject({
    reads: [
      {path: 'a.ts', sha: 'sha-a.ts'},
      {path: 'b.ts', sha: 'sha-b.ts'},
    ],
  })
})

test('createReviewAgentAsk puts the error of a failed tool in the content, so the turn goes on', async () => {
  const {agent, results} = callingTools(readCall('a.ts'))
  const tools: ReviewTools = {
    ...fakeTools(),
    run: async () => {
      throw new Error('GitHub is down')
    },
  }

  const result = await ask(agent)({...params, tools})

  expect(results).toEqual([{content: 'The tool failed: Error: GitHub is down'}])
  expect(result).toMatchObject({text: answer.text, reads: []})
})

test('createReviewAgentAsk cuts tool output past the budget of the tool loop', async () => {
  const {agent, results} = callingTools(readCall('a.ts'), readCall('b.ts'), readCall('c.ts'))
  const tools = fakeTools((call) =>
    call.arguments.includes('a.ts')
      ? {content: 'a'.repeat(MAX_TOOL_OUTPUT_CHARS - 10)}
      : {content: 'b'.repeat(100)},
  )

  await ask(agent)({...params, tools})

  expect(results.map(({content}) => content)).toEqual([
    'a'.repeat(MAX_TOOL_OUTPUT_CHARS - 10),
    `${'b'.repeat(10)}${CUT_NOTE}`,
    CUT_NOTE,
  ])
})

test('createReviewAgentAsk does not run the tool calls past the limit of the tool loop', async () => {
  const limit = MAX_TOOL_ROUNDS * MAX_TOOL_CALLS_PER_ROUND
  const {agent, results} = callingTools(
    ...Array.from({length: limit + 1}, (_, index) => readCall(`${index}.ts`)),
  )
  const tools = fakeTools()

  await ask(agent)({...params, tools})

  expect(tools.run).toHaveBeenCalledTimes(limit)
  expect(results.at(-1)).toEqual({
    content: 'Not run: the tool call limit for this review is used up. Answer with what you have.',
  })
})

test('createReviewAgentAsk logs one agent call event with the run, the review, the model that answered, and the usage', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent} = callingTools(readCall('a.ts'))

  await ask(
    agent,
    log,
  )({...params, tools: fakeTools(), eventFields: {reviewer: 'security', path: 'a.ts'}})

  expect(log).toHaveBeenCalledExactlyOnceWith({
    event: 'agent call',
    ...sharedFields,
    reviewer: 'security',
    path: 'a.ts',
    outcome: 'success',
    reason: undefined,
    durationMs: expect.any(Number),
    toolCalls: 1,
    agentModel: 'vendor/agent-model',
    inputTokens: 100,
    outputTokens: 20,
    reasoningTokens: 5,
    cachedInputTokens: 30,
    costUsd: 0.001,
  })
})

test.each([
  {
    name: 'an answer with the status unanswered',
    agent: answering({
      ...answer,
      status: 'unanswered',
      text: undefined,
      reason: 'Model unavailable',
    }),
    error: 'The review agent did not answer: Model unavailable',
    retryable: false,
    usage,
    outcome: 'unanswered',
  },
  {
    name: 'an unanswered answer without a reason',
    agent: answering({...answer, status: 'unanswered', text: undefined}),
    error: 'The review agent did not answer: no reason given',
    retryable: false,
    usage,
    outcome: 'unanswered',
  },
  {
    name: 'an answer without text',
    agent: answering({...answer, text: ''}),
    error: 'The review agent gave an empty answer',
    retryable: false,
    usage,
    outcome: 'unanswered',
  },
  {
    name: 'an answer of another shape',
    agent: answering({status: 'done', text: 'ready'}),
    error: "The review agent's answer has an unexpected shape",
    retryable: false,
    usage: NO_USAGE,
    outcome: 'error',
  },
  {
    name: 'a call that fails',
    agent: {
      ask: vi.fn<ReviewAgent['ask']>(async () => {
        throw new Error('Durable Object reset')
      }),
    },
    error: 'The call to the review agent failed: Error: Durable Object reset',
    retryable: true,
    usage: NO_USAGE,
    outcome: 'error',
  },
])(
  'createReviewAgentAsk fails on $name, and only a failed call can succeed on a new attempt',
  async ({agent, error, retryable, usage: billed, outcome}) => {
    const log = vi.fn<LogWideEvent>()

    const result = await ask(agent, log)(params)

    assert('error' in result)
    expect(result.error).toBeInstanceOf(ReviewAgentError)
    expect(String(result.error)).toContain(error)
    expect(isRetryable(result.error)).toBe(retryable)
    expect(result.usage).toEqual(billed)
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({outcome, reason: expect.stringContaining(error)}),
    )
  },
)

test('createReviewAgentAsk fails after its time limit and then refuses each tool call of the ask', async () => {
  const released = Promise.withResolvers<undefined>()
  const lateToolCall = Promise.withResolvers<{content: string}>()
  const tools = fakeTools()
  const agent = {
    ask: vi.fn<ReviewAgent['ask']>(async ({runTool}) => {
      await released.promise
      assert.isDefined(runTool)
      lateToolCall.resolve(runTool(readCall('a.ts')))
      return answer
    }),
  }
  const log = vi.fn<LogWideEvent>()

  const result = await createReviewAgentAsk({agent, log, sharedFields, timeoutMs: 1})({
    ...params,
    tools,
  })
  released.resolve(undefined)

  assert('error' in result)
  expect(String(result.error)).toContain('The review agent did not answer in 1 ms')
  expect(isRetryable(result.error)).toBe(false)
  await expect(lateToolCall.promise).rejects.toThrow('The time limit of the review agent is over.')
  expect(tools.run).not.toHaveBeenCalled()
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({outcome: 'error', toolCalls: 0}),
  )
})
