import {assert, expect, test, vi} from 'vitest'
import type {RepositorySnapshot} from './repository-snapshot'
import type {ReviewAgent} from './review-agent'
import {probeReviewAgent} from './review-agent-probe'
import {createReviewTools} from './review-tools'
import type {LogWideEvent} from './wide-event'

const usage = {
  inputTokens: 12,
  outputTokens: 3,
  reasoningTokens: 1,
  cachedInputTokens: 4,
  costUsd: 0.0002,
}
const model = 'vendor/agent-model'
const sharedFields = {runId: 'review-run', pullNumber: 7}

const snapshot: RepositorySnapshot = {
  entries: new Map([
    ['', {type: 'tree', sha: 'root'}],
    ['README.md', {type: 'blob', sha: 'readme', sizeBytes: 6}],
    ['src', {type: 'tree', sha: 'src'}],
    ['src/a.ts', {type: 'blob', sha: 'a', sizeBytes: 12}],
  ]),
  readBlob: async () => new TextEncoder().encode('# Repo'),
}
const loadSnapshot = async () => snapshot

const answering = (answer: unknown) => ({ask: vi.fn<ReviewAgent['ask']>(async () => answer)})

test('probeReviewAgent sends the review tools of the head and logs the answer with the tool calls, the usage and the shared fields', async () => {
  const log = vi.fn<LogWideEvent>()
  const agent = answering({status: 'done', text: '2', model, toolCalls: 1, ...usage})

  await probeReviewAgent({agent, loadSnapshot, log, sharedFields})

  expect(agent.ask).toHaveBeenCalledExactlyOnceWith({
    prompt: expect.stringContaining('list_directory'),
    system: expect.any(String),
    tools: createReviewTools(snapshot).definitions,
    runTool: expect.any(Function),
    maxSteps: 3,
  })
  expect(log).toHaveBeenCalledExactlyOnceWith({
    event: 'review agent probe',
    ...sharedFields,
    outcome: 'success',
    durationMs: expect.any(Number),
    agentModel: model,
    answer: '2',
    reason: undefined,
    toolCalls: 1,
    ...usage,
  })
})

test('probeReviewAgent runs the tool calls of the agent on the head and sends back only the content', async () => {
  const {ask} = answering({status: 'done', text: '2', model, toolCalls: 2, ...usage})
  await probeReviewAgent({agent: {ask}, loadSnapshot, log: vi.fn<LogWideEvent>(), sharedFields})
  const [{runTool}] = ask.mock.calls[0]
  assert.isDefined(runTool)

  await expect(
    Promise.all([
      runTool({name: 'list_directory', arguments: JSON.stringify({path: ''})}),
      runTool({name: 'read_file', arguments: JSON.stringify({path: 'README.md'})}),
    ]),
  ).resolves.toEqual([
    {content: '/:\nREADME.md\nsrc/'},
    {content: 'README.md, lines 1-1 of 1:\nL1: # Repo'},
  ])
})

test('probeReviewAgent logs only the start of a long answer', async () => {
  const log = vi.fn<LogWideEvent>()

  await probeReviewAgent({
    agent: answering({status: 'done', text: 'r'.repeat(500), model, toolCalls: 1, ...usage}),
    loadSnapshot,
    log,
    sharedFields,
  })

  expect(log).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({answer: 'r'.repeat(200)}))
})

test('probeReviewAgent logs the reason when the agent has no answer', async () => {
  const log = vi.fn<LogWideEvent>()

  await probeReviewAgent({
    agent: answering({
      status: 'unanswered',
      reason: 'The provider refused',
      model,
      toolCalls: 0,
      ...usage,
    }),
    loadSnapshot,
    log,
    sharedFields,
  })

  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      outcome: 'unanswered',
      answer: undefined,
      reason: 'The provider refused',
    }),
  )
})

test.each<{
  name: string
  agent: ReviewAgent
  loadSnapshot?: () => Promise<RepositorySnapshot | undefined>
  error: string
}>([
  {
    name: 'GitHub cut the tree of the head',
    agent: answering({status: 'done', text: '2', model, toolCalls: 1, ...usage}),
    loadSnapshot: async () => undefined,
    error: 'Error: GitHub cut the tree of the head commit',
  },
  {
    name: 'the tree of the head does not load',
    agent: answering({status: 'done', text: '2', model, toolCalls: 1, ...usage}),
    loadSnapshot: async () => {
      throw new Error('Bad Gateway')
    },
    error: 'Error: Bad Gateway',
  },
  {
    name: 'the call fails',
    agent: {
      ask: async () => {
        throw new Error('The harness Worker is down')
      },
    },
    error: 'Error: The harness Worker is down',
  },
  {
    name: 'the answer has no usage',
    agent: answering({status: 'done', text: 'ready'}),
    error: 'inputTokens',
  },
  {
    name: 'the agent does not answer in time',
    agent: {ask: () => new Promise(() => {})},
    error: 'Error: The review agent did not answer in 5 ms',
  },
])(
  'probeReviewAgent logs an error event and does not throw when $name',
  async ({agent, loadSnapshot: load = loadSnapshot, error}) => {
    const log = vi.fn<LogWideEvent>()

    await expect(
      probeReviewAgent({agent, loadSnapshot: load, log, sharedFields, timeoutMs: 5}),
    ).resolves.toBeUndefined()

    expect(log).toHaveBeenCalledExactlyOnceWith({
      event: 'review agent probe',
      ...sharedFields,
      outcome: 'error',
      durationMs: expect.any(Number),
      error: expect.stringContaining(error),
    })
  },
)
