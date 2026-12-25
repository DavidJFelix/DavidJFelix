import {assert, expect, test, vi} from 'vitest'
import {isRetryable} from './ask-model'
import {FINDINGS_ANSWER_SHAPE} from './findings'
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
const ANSWER_NOW =
  'The other tools are off now. Call submit_answer with the JSON answer that the instructions give. Leave out each finding that you could not check.'
const NOT_RUN_OVER_BUDGET = `Not run: the tool budget for this review is used up. ${ANSWER_NOW}`
const CUT_OVER_BUDGET = `\n(Cut: the tool budget for this review is used up.) ${ANSWER_NOW}`
const LAST_READ = `\n\n${ANSWER_NOW}`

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

const ENDED_BY_CALLER = 'ended by the caller'

// Runs the calls of each step through the callback of the request, the calls
// of one step at the same time, as the harness can. Like the harness, it stops
// after a tool result with `endTurn`.
function runningSteps(steps: readonly ReviewToolCall[][], value: object = {}) {
  const results: string[][] = []
  const agent = {
    ask: vi.fn<ReviewAgent['ask']>(async ({runTool}) => {
      assert.isDefined(runTool)
      let toolCalls = 0
      let ended = false
      await steps.reduce(async (earlier, calls) => {
        await earlier
        if (ended) {
          return
        }
        const outputs = await Promise.all(calls.map(runTool))
        toolCalls += calls.length
        results.push(outputs.map(({content}) => content))
        ended = outputs.some(({endTurn}) => endTurn === true)
      }, Promise.resolve())
      return {
        ...answer,
        ...(ended ? {reason: ENDED_BY_CALLER, text: ''} : {}),
        ...value,
        toolCalls,
      }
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
    maxSteps: 16,
    answerTool: {name: 'submit_answer', note: ANSWER_NOW},
    answerDeadlineMs: 240_000,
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
    maxSteps: 16,
    answerTool: {name: 'submit_answer', note: ANSWER_NOW},
    answerDeadlineMs: 240_000,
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
    [submitCall(findings), submitCall('{"findings":[]}'), readCall('a.ts')],
  ])
  const tools = fakeTools()

  const result = await ask(agent, log)({...params, tools})

  expect(results).toEqual([[ANSWER_IN, ANSWER_IN, `Not run: ${ANSWER_IN}`]])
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

// Numbers the steps from 1, as the harness does.
const numbered = (steps: readonly ReviewToolCall[][]): ReviewToolCall[][] =>
  steps.map((calls, index) => calls.map((call) => ({...call, step: index + 1})))

const reads = (...paths: string[]) => paths.map(readCall)

// As runningSteps, and also records whether each tool result ends the turn.
function recordingSteps(steps: readonly ReviewToolCall[][]) {
  const endTurns: boolean[] = []
  const {agent, results} = runningSteps(steps)
  const runSteps = agent.ask
  agent.ask = vi.fn<ReviewAgent['ask']>(async (request) => {
    const {runTool} = request
    assert.isDefined(runTool)
    return runSteps({
      ...request,
      runTool: async (call) => {
        const result = await runTool(call)
        endTurns.push(result.endTurn === true)
        return result
      },
    })
  })
  return {agent, results, endTurns}
}

test('createReviewAgentAsk ends the turn at the tool result of the answer', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent, results, endTurns} = recordingSteps([
    [readCall('a.ts')],
    [submitCall(findings)],
    [readCall('b.ts')],
  ])

  const result = await ask(agent, log)({...params, tools: fakeTools()})

  expect(endTurns).toEqual([false, true])
  expect(results).toEqual([['text of a.ts'], [ANSWER_IN]])
  expect(result).toMatchObject({text: findings})
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({outcome: 'success', answerSource: 'submit', endedBy: 'answer'}),
  )
})

test.each([
  {
    name: 'the third tool call that the budget refuses',
    steps: [
      ...Array.from({length: 13}, (_, index) => [readCall(`${index}.ts`)]),
      [submitCall(findings)],
    ],
    endedBy: 'budget',
    error: 'The review ended with no answer because the tool budget refused tool calls in 3 steps',
  },
  {
    name: 'the third submit_answer call with no answer',
    steps: [[submitCall('{}')], [submitCall('{}')], [submitCall(' ')], [submitCall(findings)]],
    endedBy: 'empty-submits',
    error: 'The review ended with no answer because submit_answer calls in 3 steps had no answer',
  },
])(
  'createReviewAgentAsk ends the turn at $name, and the ask fails with no answer',
  async ({steps, endedBy, error}) => {
    const log = vi.fn<LogWideEvent>()
    const {agent, endTurns} = recordingSteps(steps)

    const result = await ask(agent, log)({...params, tools: fakeTools()})

    expect(endTurns).toEqual([...Array.from({length: steps.length - 2}, () => false), true])
    assert('error' in result)
    expect(String(result.error)).toContain(error)
    expect(isRetryable(result.error)).toBe(false)
    expect(result.usage).toEqual(usage)
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({outcome: 'unanswered', answerSource: 'none', endedBy}),
    )
  },
)

test('createReviewAgentAsk goes on after two steps with refused reads, as on PR 1319, and takes the answer of the next step', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent, results, endTurns} = recordingSteps(
    numbered([
      reads('0.ts', '1.ts', '2.ts'),
      reads('3.ts', '4.ts'),
      reads('5.ts', '6.ts'),
      reads('7.ts', '8.ts'),
      reads('9.ts', '10.ts'),
      reads('11.ts', '12.ts'),
      [submitCall(findings)],
    ]),
  )

  const result = await ask(agent, log)({...params, tools: fakeTools()})

  expect(results.slice(4)).toEqual([
    [`text of 9.ts${LAST_READ}`, NOT_RUN_OVER_BUDGET],
    [NOT_RUN_OVER_BUDGET, NOT_RUN_OVER_BUDGET],
    [ANSWER_IN],
  ])
  expect(endTurns.at(-1)).toBe(true)
  expect(endTurns.slice(0, -1)).not.toContain(true)
  expect(result).toMatchObject({text: findings})
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({outcome: 'success', endedBy: 'answer', refusedSteps: 2}),
  )
})

test('createReviewAgentAsk ends the turn at the third step with a refused read', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent, results} = recordingSteps(
    numbered([
      reads(...Array.from({length: 10}, (_, index) => `${index}.ts`)),
      reads('a.ts', 'b.ts'),
      reads('c.ts'),
      reads('d.ts', 'e.ts'),
      [submitCall(findings)],
    ]),
  )

  const result = await ask(agent, log)({...params, tools: fakeTools()})

  expect(results).toHaveLength(4)
  assert('error' in result)
  expect(String(result.error)).toContain(
    'The review ended with no answer because the tool budget refused tool calls in 3 steps',
  )
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({outcome: 'unanswered', endedBy: 'budget', refusedSteps: 3}),
  )
})

test('createReviewAgentAsk counts two submit_answer calls with no answer in one step once', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent} = runningSteps(
    numbered([[submitCall('{}'), submitCall('{}')], [submitCall(' ')], [submitCall(findings)]]),
  )

  const result = await ask(agent, log)({...params, tools: fakeTools()})

  expect(result).toMatchObject({text: findings})
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({outcome: 'success', endedBy: 'answer', emptySubmits: 3}),
  )
})

test('createReviewAgentAsk counts each refused read without a step as a step of its own', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent, results} = runningSteps([reads('a.ts', 'b.ts', 'c.ts'), [submitCall(findings)]])

  const result = await ask(agent, log)(params)

  expect(results).toHaveLength(1)
  assert('error' in result)
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({outcome: 'unanswered', endedBy: 'budget', refusedSteps: 3}),
  )
})

// As the harness on OpenCode: after a result that names the only tool, the
// model makes the forced call in place of the calls of its step.
function obeyingSteps(steps: readonly ReviewToolCall[][], forcedCall: ReviewToolCall) {
  const results: {content: string; endTurn?: true; onlyTool?: string}[][] = []
  const agent = {
    ask: vi.fn<ReviewAgent['ask']>(async ({runTool}) => {
      assert.isDefined(runTool)
      let toolCalls = 0
      let ended = false
      let onlyTool: string | undefined
      await steps.reduce(async (earlier, calls) => {
        await earlier
        if (ended) {
          return
        }
        const made = onlyTool === undefined ? calls : [forcedCall]
        const outputs = await Promise.all(made.map(runTool))
        toolCalls += made.length
        results.push(outputs)
        ended = outputs.some(({endTurn}) => endTurn === true)
        onlyTool ??= outputs.find((output) => output.onlyTool !== undefined)?.onlyTool
      }, Promise.resolve())
      return {...answer, ...(ended ? {reason: ENDED_BY_CALLER, text: ''} : {}), toolCalls}
    }),
  }
  return {agent, results}
}

const outputBudgetTools = () =>
  fakeTools((call) =>
    call.arguments.includes('c.ts')
      ? {content: 'c'.repeat(100)}
      : {content: 'a'.repeat(MAX_TOOL_OUTPUT_CHARS / 2 - 10)},
  )

const PR_1320_STEPS = numbered([
  reads('a.ts', 'b.ts'),
  reads('c.ts'),
  reads('d.ts'),
  reads('e.ts'),
  reads('f.ts'),
])

test('createReviewAgentAsk allows only submit_answer after the output budget, and takes the answer that the harness then forces, as on PR 1320', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent, results} = obeyingSteps(PR_1320_STEPS, submitCall(findings))

  const result = await ask(agent, log)({...params, tools: outputBudgetTools()})

  expect(results[0]?.map(({onlyTool}) => onlyTool)).toEqual([undefined, undefined])
  expect(results[1]).toEqual([
    {content: `${'c'.repeat(20)}${CUT_OVER_BUDGET}`, onlyTool: 'submit_answer'},
  ])
  expect(results[2]).toEqual([{content: ANSWER_IN, endTurn: true, onlyTool: 'submit_answer'}])
  expect(result).toMatchObject({text: findings})
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({outcome: 'success', endedBy: 'answer', answerOnly: true}),
  )
})

test('createReviewAgentAsk ends as before when the harness ignores the only tool', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent} = runningSteps(PR_1320_STEPS)

  const result = await ask(agent, log)({...params, tools: outputBudgetTools()})

  assert('error' in result)
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({outcome: 'unanswered', endedBy: 'budget', answerOnly: true}),
  )
})

test('createReviewAgentAsk allows only submit_answer from the result of the last read that the budget allows', async () => {
  const {agent, results} = obeyingSteps(
    numbered([...Array.from({length: 10}, (_, index) => reads(`${index}.ts`)), reads('x.ts')]),
    submitCall(findings),
  )

  const result = await ask(agent)({...params, tools: fakeTools()})

  expect(results[8]).toEqual([{content: 'text of 8.ts'}])
  expect(results[9]).toEqual([{content: `text of 9.ts${LAST_READ}`, onlyTool: 'submit_answer'}])
  expect(result).toMatchObject({text: findings})
})

test('createReviewAgentAsk allows only submit_answer from a refused read on', async () => {
  const {agent, results} = obeyingSteps(
    numbered([reads('a.ts'), reads('b.ts')]),
    submitCall(findings),
  )

  const result = await ask(agent)(params)

  expect(results[0]).toEqual([{content: NOT_RUN_OVER_BUDGET, onlyTool: 'submit_answer'}])
  expect(result).toMatchObject({text: findings})
})

test('createReviewAgentAsk says that the model ignored the only tool when it ended the turn with no answer after it', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent} = runningSteps([reads('a.ts')], {text: 'MAXIMUM STEPS REACHED'})

  const result = await ask(agent, log)(params)

  assert('error' in result)
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      outcome: 'unanswered',
      endedBy: 'answer-only-ignored',
      answerOnly: true,
    }),
  )
})

test('createReviewAgentAsk says that the harness ignored the end of the turn when it went on after endTurn', async () => {
  const log = vi.fn<LogWideEvent>()
  const agent = {
    ask: vi.fn<ReviewAgent['ask']>(async ({runTool}) => {
      assert.isDefined(runTool)
      await Array.from({length: 15}, (_, index) => readCall(`${index}.ts`)).reduce(
        async (earlier, call) => {
          await earlier
          await runTool(call)
        },
        Promise.resolve(),
      )
      return {...answer, text: 'MAXIMUM STEPS REACHED', toolCalls: 15}
    }),
  }

  const result = await ask(agent, log)({...params, tools: fakeTools()})

  assert('error' in result)
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({outcome: 'unanswered', endedBy: 'end-ignored'}),
  )
})

test('createReviewAgentAsk takes a final text with a JSON object as the answer when no submit_answer call had one', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent} = runningSteps([[submitCall('{}')]], {text: `Done.\n${findings}`})

  const result = await ask(agent, log)({...params, tools: fakeTools()})

  expect(result).toEqual({text: `Done.\n${findings}`, usage, reads: []})
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      outcome: 'success',
      answerSource: 'text',
      endedBy: 'model',
      emptySubmits: 1,
    }),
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
      endedBy: 'harness',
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
    reason: ENDED_BY_CALLER,
    answerSource: 'submit',
    endedBy: 'answer',
    finalText: undefined,
    durationMs: expect.any(Number),
    emptySubmits: 0,
    refusedSteps: 0,
    budgetEnded: false,
    answerOnly: false,
    answerCallWithoutReasoning: false,
    deadlineCut: false,
    emptyStopCut: false,
    toolCalls: 2,
    agentModel: 'vendor/agent-model',
    inputTokens: 100,
    outputTokens: 20,
    reasoningTokens: 5,
    cachedInputTokens: 30,
    costUsd: 0.001,
  })
})

test('createReviewAgentAsk logs an answer from the answer call without reasoning of the harness', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent} = runningSteps([[submitCall(findings)]], {answerCallWithoutReasoning: true})

  const result = await ask(agent, log)({...params, tools: fakeTools()})

  expect(result).toMatchObject({text: findings})
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      outcome: 'success',
      answerSource: 'submit',
      answerCallWithoutReasoning: true,
    }),
  )
})

test.each([
  [90_000, 30_000],
  [1, 0],
])(
  'createReviewAgentAsk with a time limit of %i ms sends the answer deadline %i ms',
  async (timeoutMs, answerDeadlineMs) => {
    const agent = answering()

    await createReviewAgentAsk({agent, log: vi.fn<LogWideEvent>(), sharedFields, timeoutMs})(params)

    expect(agent.ask).toHaveBeenCalledWith(expect.objectContaining({answerDeadlineMs}))
  },
)

test('createReviewAgentAsk logs a model call that the harness cut at the answer deadline', async () => {
  const log = vi.fn<LogWideEvent>()
  const {agent} = runningSteps([[readCall('a.ts')], [submitCall(findings)]], {
    answerCallWithoutReasoning: true,
    deadlineCut: true,
  })

  const result = await ask(agent, log)({...params, tools: fakeTools()})

  expect(result).toMatchObject({text: findings})
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      outcome: 'success',
      endedBy: 'answer',
      answerCallWithoutReasoning: true,
      deadlineCut: true,
    }),
  )
})

test('createReviewAgentAsk logs an answer call after an empty stop that gave no answer either', async () => {
  const log = vi.fn<LogWideEvent>()
  const reason =
    'The answer call without reasoning gave no answer (finish reason stop, no text and no tool call, 3 output tokens).'
  const agent = answering({
    ...answer,
    status: 'unanswered',
    text: '',
    reason,
    answerCallWithoutReasoning: true,
    emptyStopCut: true,
  })

  const result = await ask(agent, log)({...params, tools: fakeTools()})

  assert('error' in result)
  expect(String(result.error)).toContain(`The review agent did not answer: ${reason}`)
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      outcome: 'unanswered',
      endedBy: 'harness',
      answerCallWithoutReasoning: true,
      deadlineCut: false,
      emptyStopCut: true,
    }),
  )
})

test('createReviewAgentAsk logs the marks of the harness on a tool call when the time limit passes after it', async () => {
  const released = Promise.withResolvers<undefined>()
  const agent = {
    ask: vi.fn<ReviewAgent['ask']>(async ({runTool}) => {
      assert.isDefined(runTool)
      await runTool({
        ...submitCall(findings),
        step: 3,
        answerCallWithoutReasoning: true,
        deadlineCut: true,
        emptyStopCut: true,
      })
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

  expect(result).toMatchObject({text: findings})
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      endedBy: 'time-limit',
      answerCallWithoutReasoning: true,
      deadlineCut: true,
      emptyStopCut: true,
    }),
  )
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
    endedBy: 'harness',
  },
  {
    name: 'an unanswered answer without a reason',
    agent: answering({...answer, status: 'unanswered', text: undefined}),
    error: 'The review agent did not answer: no reason given',
    retryable: false,
    usage,
    outcome: 'unanswered',
    endedBy: 'harness',
  },
  {
    name: 'an answer without text',
    agent: answering({...answer, text: ''}),
    error: 'The review agent gave an empty answer',
    retryable: false,
    usage,
    outcome: 'unanswered',
    endedBy: 'model',
  },
  {
    name: 'an answer of another shape',
    agent: answering({status: 'done', text: 'ready'}),
    error: "The review agent's answer has an unexpected shape",
    retryable: false,
    usage: NO_USAGE,
    outcome: 'error',
    endedBy: 'error',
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
    endedBy: 'error',
  },
])(
  'createReviewAgentAsk fails on $name, and only a failed call can succeed on a new attempt',
  async ({agent, error, retryable, usage: billed, outcome, endedBy}) => {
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
        endedBy,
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
    expect.objectContaining({
      outcome: 'error',
      answerSource: 'none',
      endedBy: 'time-limit',
      toolCalls: 0,
    }),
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

test('createReviewAgentAsk shows the model the answer shape, and OpenCode keeps the open schema of submit_answer', async () => {
  const {agent} = runningSteps([[submitCall(findings)]])

  await ask(agent)({...params, answerShape: FINDINGS_ANSWER_SHAPE})

  expect(agent.ask).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      tools: [{...SUBMIT_ANSWER_TOOL, modelParameters: FINDINGS_ANSWER_SHAPE}],
    }),
  )
})
