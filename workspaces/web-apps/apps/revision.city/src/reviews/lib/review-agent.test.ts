import {assert, expect, test, vi} from 'vitest'
import {isRetryable} from './ask-model'
import {NO_USAGE} from './openrouter'
import {createReviewAgentAsk, type ReviewAgent, ReviewAgentError} from './review-agent'
import type {ReviewToolCall, ReviewTools, ToolOutput} from './review-tools'
import {MAX_TOOL_OUTPUT_CHARS, SUBMIT_ANSWER_TOOL} from './tool-loop'
import type {LogWideEvent} from './wide-event'

const answer = {
  status: 'done',
  text: '',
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
const findings = '{"findings":[{"title":"Bug"}]}'

const ANSWER_IN = 'Your answer is in. End your turn now, with no more tool calls and no text.'
const NOT_RUN_OVER_BUDGET =
  'Not run: the tool budget for this review is used up. Call submit_answer with the JSON answer that the instructions give. Leave out each finding that you could not check.'
const CUT_OVER_BUDGET =
  '\n(Cut: the tool budget for this review is used up.) Call submit_answer with the JSON answer that the instructions give. Leave out each finding that you could not check.'

const readCall = (path: string): ReviewToolCall => ({
  name: 'read_file',
  arguments: JSON.stringify({path}),
})

const submitCall = (args: string): ReviewToolCall => ({name: 'submit_answer', arguments: args})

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

// Runs the calls of each step through the callback of the request, the calls
// of one step at the same time, as the harness can, and then answers.
function runningSteps(steps: readonly ReviewToolCall[][], value: object = answer) {
  const results: string[][] = []
  const agent = {
    ask: vi.fn<ReviewAgent['ask']>(async ({runTool}) => {
      assert.isDefined(runTool)
      await steps.reduce(async (earlier, calls) => {
        await earlier
        const outputs = await Promise.all(calls.map(runTool))
        results.push(outputs.map(({content}) => content))
      }, Promise.resolve())
      return {...answer, ...value, toolCalls: steps.flat().length}
    }),
  }
  return {agent, results}
}

const ask = (agent: ReviewAgent, log: LogWideEvent = vi.fn<LogWideEvent>()) =>
  createReviewAgentAsk({agent, log, sharedFields})

test('createReviewAgentAsk sends the tools and submit_answer with a callback and a step limit, and takes the answer from submit_answer', async () => {
  const {agent} = runningSteps([[readCall('a.ts')], [submitCall(findings)]])
  const tools = fakeTools()

  const result = await ask(agent)({...params, tools})

  expect(agent.ask).toHaveBeenCalledExactlyOnceWith({
    ...params,
    tools: [...tools.definitions, SUBMIT_ANSWER_TOOL],
    runTool: expect.any(Function),
    maxSteps: 15,
  })
  expect(result).toEqual({text: findings, usage, reads: [{path: 'a.ts', sha: 'sha-a.ts'}]})
})

test('createReviewAgentAsk sends only submit_answer for an ask without tools, and does not run a read for it', async () => {
  const {agent, results} = runningSteps([[readCall('a.ts')], [submitCall(findings)]])

  const result = await ask(agent)(params)

  expect(agent.ask).toHaveBeenCalledExactlyOnceWith({
    ...params,
    tools: [SUBMIT_ANSWER_TOOL],
    runTool: expect.any(Function),
    maxSteps: 15,
  })
  expect(results).toEqual([[NOT_RUN_OVER_BUDGET], [ANSWER_IN]])
  expect(result).toEqual({text: findings, usage, reads: []})
})

test('createReviewAgentAsk runs each tool call here, sends back only the content, and records each path once', async () => {
  const {agent, results} = runningSteps([
    [readCall('a.ts'), readCall('a.ts'), readCall('b.ts')],
    [submitCall(findings)],
  ])

  const result = await ask(agent)({...params, tools: fakeTools()})

  expect(results[0]).toEqual(['text of a.ts', 'text of a.ts', 'text of b.ts'])
  expect(result).toMatchObject({
    reads: [
      {path: 'a.ts', sha: 'sha-a.ts'},
      {path: 'b.ts', sha: 'sha-b.ts'},
    ],
  })
})

test('createReviewAgentAsk puts the error of a failed tool in the content, so the turn goes on', async () => {
  const {agent, results} = runningSteps([[readCall('a.ts')], [submitCall(findings)]])
  const tools: ReviewTools = {
    ...fakeTools(),
    run: async () => {
      throw new Error('GitHub is down')
    },
  }

  const result = await ask(agent)({...params, tools})

  expect(results[0]).toEqual(['The tool failed: Error: GitHub is down'])
  expect(result).toMatchObject({text: findings, reads: []})
})

test('createReviewAgentAsk keeps the first submit_answer call with an answer, and runs no tool after it', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent, results} = runningSteps([
    [submitCall(findings)],
    [submitCall('{"findings":[]}'), readCall('a.ts')],
  ])
  const tools = fakeTools()

  const result = await ask(agent, log)({...params, tools})

  expect(results).toEqual([[ANSWER_IN], [ANSWER_IN, `Not run: ${ANSWER_IN}`]])
  expect(tools.run).not.toHaveBeenCalled()
  expect(result).toMatchObject({text: findings})
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({outcome: 'success', answerSource: 'submit', emptySubmits: 0}),
  )
})

test.each([
  {name: 'an empty object', args: '{}'},
  {name: 'empty arguments', args: ' '},
])(
  'createReviewAgentAsk asks for the answer again after a submit_answer call with $name',
  async ({args}) => {
    const log = vi.fn<LogWideEvent>()
    const {agent, results} = runningSteps([[submitCall(args)], [submitCall(findings)]])

    const result = await ask(agent, log)({...params, tools: fakeTools()})

    expect(results).toEqual([
      [
        'Not submitted: the submit_answer call had no answer in its arguments. Call submit_answer with the JSON answer that the instructions give. Leave out each finding that you could not check.',
      ],
      [ANSWER_IN],
    ])
    expect(result).toMatchObject({text: findings})
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({answerSource: 'submit', emptySubmits: 1}),
    )
  },
)

test('createReviewAgentAsk cuts the tool output that passes the output budget, and then runs no more reads', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent, results} = runningSteps([
    [readCall('a.ts'), readCall('b.ts'), readCall('c.ts')],
    [readCall('d.ts')],
    [submitCall(findings)],
  ])
  const tools = fakeTools((call) =>
    call.arguments.includes('a.ts')
      ? {content: 'a'.repeat(MAX_TOOL_OUTPUT_CHARS - 10)}
      : {content: 'b'.repeat(100)},
  )

  await ask(agent, log)({...params, tools})

  expect(results.slice(0, 2)).toEqual([
    [
      'a'.repeat(MAX_TOOL_OUTPUT_CHARS - 10),
      `${'b'.repeat(10)}${CUT_OVER_BUDGET}`,
      CUT_OVER_BUDGET,
    ],
    [NOT_RUN_OVER_BUDGET],
  ])
  expect(tools.run).toHaveBeenCalledTimes(3)
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({answerSource: 'submit', budgetEnded: true}),
  )
})

test('createReviewAgentAsk runs no read past the tool call budget, and tells the model to submit', async () => {
  const log = vi.fn<LogWideEvent>()
  const reads = Array.from({length: 11}, (_, index) => [readCall(`${index}.ts`)])
  const {agent, results} = runningSteps([...reads, [submitCall(findings)]])
  const tools = fakeTools()

  const result = await ask(agent, log)({...params, tools})

  expect(tools.run).toHaveBeenCalledTimes(10)
  expect(results.at(-2)).toEqual([NOT_RUN_OVER_BUDGET])
  expect(result).toMatchObject({text: findings})
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({answerSource: 'submit', budgetEnded: true}),
  )
})

test('createReviewAgentAsk takes a final text with a JSON object as the answer when no submit_answer call had one', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent} = runningSteps([[submitCall('{}')]], {text: `Done.\n${findings}`})

  const result = await ask(agent, log)({...params, tools: fakeTools()})

  expect(result).toEqual({text: `Done.\n${findings}`, usage, reads: []})
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({outcome: 'success', answerSource: 'text', emptySubmits: 1}),
  )
})

test('createReviewAgentAsk takes a submitted answer also when the harness did not answer after it', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent} = runningSteps([[submitCall(findings)]], {
    status: 'unanswered',
    reason: 'Provider returned error',
  })

  const result = await ask(agent, log)({...params, tools: fakeTools()})

  expect(result).toEqual({text: findings, usage, reads: []})
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      outcome: 'success',
      reason: 'Provider returned error',
      answerSource: 'submit',
    }),
  )
})

test('createReviewAgentAsk logs one agent call event with the run, the review, the answer source, the model that answered, and the usage', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent} = runningSteps([[readCall('a.ts')], [submitCall(findings)]])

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
    answerSource: 'submit',
    finalText: undefined,
    durationMs: expect.any(Number),
    emptySubmits: 0,
    budgetEnded: false,
    toolCalls: 2,
    agentModel: 'vendor/agent-model',
    inputTokens: 100,
    outputTokens: 20,
    reasoningTokens: 5,
    cachedInputTokens: 30,
    costUsd: 0.001,
  })
})

test('createReviewAgentAsk fails when the final text has no JSON answer, and logs the start of that text', async () => {
  const log = vi.fn<LogWideEvent>()
  const text = `You've hit your usage limit. ${'x'.repeat(300)}`

  const result = await ask(answering({...answer, text}), log)({...params, tools: fakeTools()})

  assert('error' in result)
  expect(String(result.error)).toContain('The review agent gave no JSON answer')
  expect(isRetryable(result.error)).toBe(false)
  expect(result.usage).toEqual(usage)
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      outcome: 'unanswered',
      answerSource: 'none',
      finalText: text.slice(0, 200),
    }),
  )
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
      expect.objectContaining({
        outcome,
        reason: expect.stringContaining(error),
        answerSource: 'none',
      }),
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
    expect.objectContaining({outcome: 'error', answerSource: 'none', toolCalls: 0}),
  )
})

test('createReviewAgentAsk keeps a submitted answer when the time limit passes after it', async () => {
  const released = Promise.withResolvers<undefined>()
  const agent = {
    ask: vi.fn<ReviewAgent['ask']>(async ({runTool}) => {
      assert.isDefined(runTool)
      await runTool(readCall('a.ts'))
      await runTool(submitCall(findings))
      await released.promise
      return answer
    }),
  }
  const log = vi.fn<LogWideEvent>()

  const result = await createReviewAgentAsk({agent, log, sharedFields, timeoutMs: 1})({
    ...params,
    tools: fakeTools(),
  })
  released.resolve(undefined)

  expect(result).toEqual({
    text: findings,
    usage: NO_USAGE,
    reads: [{path: 'a.ts', sha: 'sha-a.ts'}],
  })
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      outcome: 'success',
      reason: expect.stringContaining('The review agent did not answer in 1 ms'),
      answerSource: 'submit',
      toolCalls: 2,
    }),
  )
})
