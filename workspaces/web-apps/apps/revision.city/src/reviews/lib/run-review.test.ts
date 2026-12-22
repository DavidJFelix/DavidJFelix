// cSpell:ignore revisioncity -- the GitHub App's slug
import {deserialize, serialize} from 'node:v8'
import {expect, test, vi} from 'vitest'
import * as z from 'zod'
import {runCheckRunWork} from './check-run-work'
import {createMemoryChunkReviewStore} from './chunk-review-store'
import {GitHubApiError, type GitHubRequest} from './github-api'
import {type Chat, OpenRouterError} from './openrouter'
import {APP_BOT_LOGIN} from './publish-review'
import {syncCheckRunWithThreads} from './resolved-threads'
import type {ReviewAgent} from './review-agent'
import {createMemoryReviewRunStore, type ReviewRun, type ReviewRunStore} from './review-run-store'
import {REVIEWERS} from './reviewers'
import {type RunReviewParams, type RunStep, runReview} from './run-review'
import {createMemorySummaryCommentLock} from './summary-comment-lock'
import type {CheckRunWorkParams, WorkflowBinding} from './webhook'
import type {LogWideEvent, WideEvent} from './wide-event'
import {createRunStep, type DurableStep} from './workflow-step'

const headSha = 'a'.repeat(40)
const runId = 'review-run'
const baseSha = 'c'.repeat(40)
const usage = {promptTokens: 10, completionTokens: 5, costUsd: 0.01}

interface RecordedRequest {
  method: string
  path: string
  body?: unknown
}

type Route = (call: RecordedRequest) => unknown

const PULL = 'GET /repos/acme/repo/pulls/7'
const FILES = 'GET /repos/acme/repo/pulls/7/files?per_page=100&page=1'
const FILES_PAGE_2 = 'GET /repos/acme/repo/pulls/7/files?per_page=100&page=2'
const CHECK_RUNS = 'POST /repos/acme/repo/check-runs'
const CHECK_RUN = 'PATCH /repos/acme/repo/check-runs/31'
const TREE = `GET /repos/acme/repo/git/trees/${headSha}?recursive=1`
const BASE_TREE = `GET /repos/acme/repo/git/trees/${baseSha}?recursive=1`
const COMMENTS = 'GET /repos/acme/repo/pulls/7/comments?per_page=100&page=1'
const REVIEWS = 'POST /repos/acme/repo/pulls/7/reviews'
const LABEL = 'DELETE /repos/acme/repo/issues/7/labels/Revision%20City'
const GRAPHQL = 'POST /graphql'
const ISSUE_COMMENTS = 'GET /repos/acme/repo/issues/7/comments?per_page=100&page=1'
const NEW_ISSUE_COMMENT = 'POST /repos/acme/repo/issues/7/comments'
const SUMMARY_COMMENT = 'PATCH /repos/acme/repo/issues/comments/9'
const checkRunList = (sha: string) =>
  `GET /repos/acme/repo/commits/${sha}/check-runs?check_name=Revision%20City&filter=latest`
const runCheckRuns = (sha: string) =>
  `GET /repos/acme/repo/commits/${sha}/check-runs?check_name=Revision%20City&filter=all&per_page=100`
const PERMISSION = 'GET /repos/acme/repo/collaborators/maintainer/permission'

const movedSha = 'b'.repeat(40)
const openPull = {
  state: 'open',
  head: {sha: headSha},
  base: {sha: baseSha, ref: 'main', repo: {default_branch: 'main'}},
  title: 'Add a widget',
  body: 'Adds the widget that the settings page shows.',
}
const movedPull = {...openPull, head: {sha: movedSha}}

const changedFile = (filename: string, patch?: string) => ({filename, status: 'modified', patch})

const SMALL_PATCH = '@@ -1,1 +1,2 @@\n ctx\n+added'

const threadsAnswer = (...threads: {isResolved: boolean}[]) => ({
  data: {
    repository: {
      pullRequest: {
        reviewThreads: {
          pageInfo: {hasNextPage: false, endCursor: null},
          nodes: threads.map(({isResolved}) => ({
            isResolved,
            isOutdated: false,
            resolvedBy: isResolved ? {login: 'maintainer'} : null,
            comments: {nodes: [{author: {login: 'revisioncity'}}]},
          })),
        },
      },
    },
  },
})

const noCheckRuns = () => ({check_runs: []})

const checkRunUpdateSchema = z.object({
  conclusion: z.string(),
  external_id: z.string().optional(),
  output: z.object({title: z.string(), summary: z.string()}),
})

const checkRunTextSchema = z.object({output: z.object({text: z.string()})})

const postedReviewSchema = z.object({
  comments: z.array(z.object({body: z.string(), path: z.string(), line: z.number()})),
})

const commentBodySchema = z.object({body: z.string()})

// Answers each request from its route, and records it. The check run list
// shows the last update of check run 31, and the app has one open thread.
function fakeGitHub(routes: Record<string, Route> = {}) {
  const calls: RecordedRequest[] = []
  const lastCheckRun = () =>
    checkRunUpdateSchema.parse(
      calls.findLast(({method, path}) => `${method} ${path}` === CHECK_RUN)?.body,
    )
  const listedCheckRun = () => {
    const {conclusion, external_id: externalId, output} = lastCheckRun()
    return {
      check_runs: [
        {
          id: 31,
          status: 'completed',
          conclusion,
          external_id: externalId ?? null,
          app: {slug: 'revisioncity'},
          output: {...output, text: null},
        },
      ],
    }
  }
  const allRoutes: Record<string, Route> = {
    ...Object.fromEntries([headSha, movedSha].map((sha) => [checkRunList(sha), listedCheckRun])),
    ...Object.fromEntries([headSha, movedSha].map((sha) => [runCheckRuns(sha), noCheckRuns])),
    [GRAPHQL]: () => threadsAnswer({isResolved: false}),
    [PERMISSION]: () => ({permission: 'admin'}),
    [PULL]: () => openPull,
    [FILES]: () => [changedFile('src/a.ts', SMALL_PATCH)],
    [CHECK_RUNS]: () => ({id: 31}),
    [CHECK_RUN]: () => ({}),
    'GET /repos/acme/repo/check-runs/31': () => listedCheckRun().check_runs[0],
    [TREE]: () => ({sha: 'tree', truncated: false, tree: []}),
    [BASE_TREE]: () => ({sha: 'base-tree', truncated: false, tree: []}),
    [COMMENTS]: () => [],
    [REVIEWS]: () => ({id: 1}),
    [LABEL]: () => [],
    [ISSUE_COMMENTS]: () => [],
    [NEW_ISSUE_COMMENT]: () => ({}),
    ...routes,
  }
  const request: GitHubRequest = async ({method = 'GET', path, body, schema}) => {
    const call = {method, path, ...(body === undefined ? {} : {body})}
    calls.push(call)
    const route = allRoutes[`${method} ${path}`]
    if (route === undefined) {
      throw new Error(`Unexpected request: ${method} ${path}`)
    }
    return schema.parse(await route(call))
  }
  const sent = (route: string) => calls.filter(({method, path}) => `${method} ${path}` === route)
  const writes = () => calls.filter(({method}) => method !== 'GET')
  return {request, sent, writes}
}

// The pull request as GitHub shows it on each read: the last answer repeats.
const pullReads = (...answers: object[]) => {
  let reads = 0
  return () => answers[Math.min(reads++, answers.length - 1)]
}

const COST_LINES = [
  '',
  '### Cost per chunk review',
  '',
  '| Cost | Chunk | Reviewer | Prompt tokens | Completion tokens |',
  '| ---: | --- | --- | ---: | ---: |',
  `| **$${(0.01 * REVIEWERS.length).toFixed(4)}** | **Total** | | **${10 * REVIEWERS.length}** | **${5 * REVIEWERS.length}** |`,
  ...REVIEWERS.map((reviewer) => `| $0.0100 | src\\/a\\.ts | ${reviewer.id} | 10 | 5 |`),
]

// The same answer serves the chunk review and the check of each finding.
const answering = (findings: object[]) =>
  vi.fn<Chat>(async () => ({
    content: JSON.stringify({findings, confirmed: true, proof: 'a.ts line 2 adds it.'}),
    toolCalls: [],
    usage,
  }))

const highFinding = {severity: 'high', title: 'Bug', body: 'Breaks', checked: true, label: 2}

// The same answer serves the chunk review and the check of each finding.
const agentAnswering = (
  findings: object[],
  text = JSON.stringify({findings, confirmed: true, proof: 'a.ts line 2 adds it.'}),
) => ({
  ask: vi.fn<ReviewAgent['ask']>(async () => ({
    status: 'done',
    text,
    model: 'vendor/agent-model',
    toolCalls: 0,
    inputTokens: 10,
    outputTokens: 5,
    reasoningTokens: 0,
    cachedInputTokens: 0,
    costUsd: 0.01,
  })),
})

// Each reviewer reports the finding, and a second call checks it.
const CALLS_WITH_CHECKED_FINDING = 2 * REVIEWERS.length

function recordingStep() {
  const names: string[] = []
  const results = new Map<string, unknown>()
  const step: RunStep = async (name, run) => {
    names.push(name)
    const result = await run({attempt: 1, isLastAttempt: true})
    results.set(name, result)
    return result
  }
  return {step, names, results}
}

// Runs a failed step again, as the Workflow does, but only once.
const retryingStep: RunStep = async (_name, run) =>
  run({attempt: 1, isLastAttempt: false}).catch(() => run({attempt: 2, isLastAttempt: true}))

// Keeps each step result in serialized form, as the Workflow does. The key
// counts the earlier steps of the same name, as the Workflow's step count does.
// A run that stops after the step `stopAfter` throws on each step after it, and
// a later run returns the kept results and does not run those steps again.
function durableSteps() {
  const results = new Map<string, Buffer>()
  const run = (stopAfter?: string): RunStep => {
    const counts = new Map<string, number>()
    let stopped = false
    return async (name, body) => {
      if (stopped) {
        throw new Error('The instance stopped')
      }
      const count = (counts.get(name) ?? 0) + 1
      counts.set(name, count)
      const key = `${name} ${count}`
      const result = results.get(key) ?? serialize(await body({attempt: 1, isLastAttempt: true}))
      results.set(key, result)
      stopped = name === stopAfter
      return deserialize(result)
    }
  }
  return {run}
}

function fakeCheckRunWorkflow() {
  const instances = new Map<string, CheckRunWorkParams>()
  const workflow: WorkflowBinding<CheckRunWorkParams> = {
    create: async ({id, params}) => {
      if (instances.has(id)) {
        throw new Error(`The instance ${id} exists`)
      }
      instances.set(id, params)
    },
    get: async (id) => {
      if (!instances.has(id)) {
        throw new Error(`No instance ${id}`)
      }
      return {}
    },
  }
  return {workflow, instances}
}

interface RunQueuedWorkParams {
  instances: ReadonlyMap<string, CheckRunWorkParams>
  request: GitHubRequest
  reviewRunStore: ReviewRunStore
  step?: RunStep
}

// One at a time, as under the concurrency limit of CheckRunWorkflow.
async function runQueuedWork({
  instances,
  request,
  reviewRunStore,
  step = recordingStep().step,
}: RunQueuedWorkParams) {
  await [...instances.values()].reduce(
    (previous, work) =>
      previous.then(() =>
        runCheckRunWork({
          work,
          step,
          syncCheckRun: ({owner, name, pullNumber}) =>
            syncCheckRunWithThreads({request, repository: {owner, name}, pullNumber}),
          dismissCheckRun: async () => 'unchanged',
          reviewRunStore,
          log: () => {},
        }),
      ),
    Promise.resolve(),
  )
}

const checkRunText = (body: unknown) => checkRunTextSchema.parse(body).output.text

function runParams(changes: Partial<RunReviewParams> = {}): RunReviewParams {
  return {
    installationId: 5,
    repositoryId: 9,
    owner: 'acme',
    name: 'repo',
    pullNumber: 7,
    headSha,
    runId,
    step: recordingStep().step,
    request: fakeGitHub().request,
    chat: answering([]),
    store: createMemoryChunkReviewStore(),
    summaryCommentLock: createMemorySummaryCommentLock(),
    reviewRunStore: createMemoryReviewRunStore(),
    checkRunWorkflow: fakeCheckRunWorkflow().workflow,
    model: 'vendor/model',
    engine: 'tool-loop',
    log: () => {},
    ...changes,
  }
}

// The test reads each stored run from `runs`, also a superseded run.
function storedRuns() {
  const runs = new Map<string, ReviewRun>()
  return {reviewRunStore: createMemoryReviewRunStore(runs), runs}
}

const finishedRun = (changes: Partial<ReviewRun>): ReviewRun => ({
  runId,
  pullRequestKey: 'acme/repo#7',
  headSha,
  checkRunId: 31,
  status: 'passed',
  reportedFindingCount: 0,
  startedAt: expect.any(Date),
  finishedAt: expect.any(Date),
  ...changes,
})

test('runReview reviews the head, posts the findings, and fails the check on a high finding', async () => {
  const github = fakeGitHub()
  const {step, names} = recordingStep()
  const chat = answering([highFinding])
  const {reviewRunStore, runs} = storedRuns()

  await runReview(runParams({step, request: github.request, chat, reviewRunStore}))

  expect(names).toEqual([
    'start',
    'store run start',
    'read pull request and guides',
    'review 1 of 1',
    'post findings',
    'complete check run',
    'store run finish',
    'queue sync with threads',
    'update summary comment',
    'log failure run',
  ])
  expect(chat).toHaveBeenCalledTimes(CALLS_WITH_CHECKED_FINDING)
  expect(github.sent(CHECK_RUNS)).toHaveLength(1)
  // Every reviewer flagged the same line, so one comment is posted.
  expect(github.sent(REVIEWS)[0].body).toMatchObject({
    commit_id: headSha,
    comments: [{path: 'src/a.ts', line: 2}],
  })
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({
    status: 'completed',
    conclusion: 'failure',
    output: {title: '1 finding'},
    external_id: 'resolvable-findings',
  })
  expect([...runs.values()]).toEqual([
    finishedRun({
      status: 'failed-resolvable',
      reportedFindingCount: 1,
      highestReportedSeverity: 'high',
    }),
  ])
})

test('runReview stores the count and the highest severity of the reported findings', async () => {
  const github = fakeGitHub({
    [FILES]: () => [changedFile('src/a.ts', '@@ -1,1 +1,3 @@\n ctx\n+added\n+more')],
  })
  const chat = answering([
    {...highFinding, severity: 'medium', title: 'Nit', label: 3},
    highFinding,
  ])
  const {reviewRunStore, runs} = storedRuns()

  await runReview(runParams({request: github.request, chat, reviewRunStore}))

  expect(runs.get(runId)).toMatchObject({reportedFindingCount: 2, highestReportedSeverity: 'high'})
})

test.each([
  'start',
  'store run start',
  'read pull request and guides',
  'review 1 of 1',
  'post findings',
  'complete check run',
  'store run finish',
  'update summary comment',
])(
  'runReview after a restart that follows the step %s does each step one time',
  async (stopAfter) => {
    const github = fakeGitHub()
    const steps = durableSteps()
    const chat = answering([highFinding])
    const events: WideEvent[] = []
    const {reviewRunStore, runs} = storedRuns()
    const startRun = vi.spyOn(reviewRunStore, 'start')
    const finishRun = vi.spyOn(reviewRunStore, 'finish')
    const params = {
      request: github.request,
      chat,
      reviewRunStore,
      log: (event: WideEvent) => events.push(event),
    }

    // Each run has its own store, so a chunk review that runs again calls the model again.
    // The run log step catches its error, so a stop after the last step does not fail the run.
    await runReview(runParams({...params, step: steps.run(stopAfter)})).catch(() => null)
    await runReview(runParams({...params, step: steps.run()}))

    expect(github.sent(CHECK_RUNS)).toHaveLength(1)
    expect(chat).toHaveBeenCalledTimes(CALLS_WITH_CHECKED_FINDING)
    expect(github.sent(REVIEWS)).toHaveLength(1)
    expect(github.sent(CHECK_RUN)).toHaveLength(1)
    expect(github.sent(NEW_ISSUE_COMMENT)).toHaveLength(1)
    expect(events.filter(({event}) => event === 'review run')).toEqual([
      expect.objectContaining({outcome: 'failure'}),
    ])
    expect(startRun).toHaveBeenCalledOnce()
    expect(finishRun).toHaveBeenCalledOnce()
    expect(runs.get(runId)?.status).toBe('failed-resolvable')
  },
)

// The comments of a first run, as GitHub lists them on the next run.
async function postedComments() {
  const github = fakeGitHub()
  await runReview(runParams({request: github.request, chat: answering([highFinding])}))
  return postedReviewSchema
    .parse(github.sent(REVIEWS)[0].body)
    .comments.map(({body, path, line}) => ({body, path, line, user: {login: 'revisioncity[bot]'}}))
}

test.each([
  {
    name: 'passes when its thread is resolved',
    isResolved: true,
    conclusion: 'success',
    title: 'Resolved: 1 finding',
  },
  {
    name: 'fails when its thread is open',
    isResolved: false,
    conclusion: 'failure',
    title: '1 finding',
  },
])(
  'runReview with a high finding that an earlier run posted $name',
  async ({isResolved, conclusion, title}) => {
    const comments = await postedComments()
    const github = fakeGitHub({
      [COMMENTS]: () => comments,
      [GRAPHQL]: () => threadsAnswer({isResolved}),
    })
    const {workflow, instances} = fakeCheckRunWorkflow()

    await runReview(
      runParams({
        request: github.request,
        chat: answering([highFinding]),
        checkRunWorkflow: workflow,
      }),
    )
    await runQueuedWork({
      instances,
      request: github.request,
      reviewRunStore: createMemoryReviewRunStore(),
    })

    expect(github.sent(REVIEWS)).toEqual([])
    expect(github.sent(CHECK_RUN).at(-1)?.body).toMatchObject({
      conclusion,
      output: {title},
      external_id: 'resolvable-findings',
    })
  },
)

// An earlier run posted a security finding on line 12 of src/a.ts. This run
// finds a problem at the same place and words it in another way.
const OLD_FINGERPRINT = '0123456789abcdef'
const earlierComment = [
  `<!-- revision-city:${OLD_FINGERPRINT} -->`,
  '**high** (security): Token leaks',
  'The token reaches the log.',
].join('\n\n')

test.each([
  {
    name: 'open',
    isResolved: false,
    conclusion: 'failure',
    title: '1 finding',
    line: '- **high** `src/a.ts:12` (security): Bug',
  },
  {
    name: 'resolved',
    isResolved: true,
    conclusion: 'success',
    title: 'Resolved: 1 finding',
    line: '- ~~**high** `src/a.ts:12` (security): Bug~~ (resolved)',
  },
])(
  'runReview names a finding at the place of an earlier comment by that comment, and keeps its $name thread',
  async ({isResolved, conclusion, title, line}) => {
    const github = fakeGitHub({
      [FILES]: () => [changedFile('src/a.ts', '@@ -11,1 +11,2 @@\n ctx\n+added')],
      [COMMENTS]: () => [
        {body: earlierComment, path: 'src/a.ts', line: 12, user: {login: 'revisioncity[bot]'}},
      ],
      [GRAPHQL]: () => ({
        data: {
          repository: {
            pullRequest: {
              reviewThreads: {
                pageInfo: {hasNextPage: false, endCursor: null},
                nodes: [
                  {
                    isResolved,
                    isOutdated: false,
                    resolvedBy: isResolved ? {login: 'maintainer'} : null,
                    comments: {nodes: [{body: earlierComment, author: {login: 'revisioncity'}}]},
                  },
                ],
              },
            },
          },
        },
      }),
    })

    const {workflow, instances} = fakeCheckRunWorkflow()

    await runReview(
      runParams({
        request: github.request,
        chat: answering([highFinding]),
        checkRunWorkflow: workflow,
      }),
    )
    await runQueuedWork({
      instances,
      request: github.request,
      reviewRunStore: createMemoryReviewRunStore(),
    })

    expect(github.sent(REVIEWS)).toEqual([])
    const {body} = commentBodySchema.parse(github.sent(NEW_ISSUE_COMMENT)[0].body)
    expect(body).toContain(`${line} <!-- revision-city:finding ${OLD_FINGERPRINT} -->`)
    expect(github.sent(CHECK_RUN).at(-1)?.body).toMatchObject({conclusion, output: {title}})
  },
)

test('runReview keeps the failed check run when it cannot queue the sync with the threads, and warns', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const github = fakeGitHub()
  const {step, names} = recordingStep()
  const checkRunWorkflow = fakeCheckRunWorkflow().workflow
  vi.spyOn(checkRunWorkflow, 'create').mockRejectedValue(new Error('Workflows is down'))
  vi.spyOn(checkRunWorkflow, 'get').mockRejectedValue(new Error('Workflows is down'))

  await runReview(
    runParams({step, request: github.request, chat: answering([highFinding]), checkRunWorkflow}),
  )

  expect(names.slice(-5)).toEqual([
    'complete check run',
    'store run finish',
    'queue sync with threads',
    'update summary comment',
    'log failure run',
  ])
  expect(github.sent(CHECK_RUN)).toHaveLength(1)
  expect(warn).toHaveBeenCalledWith(
    'Could not queue the sync of the check run with the threads',
    expect.objectContaining({runId, error: 'Error: Workflows is down'}),
  )
  warn.mockRestore()
})

test('runReview queues the sync with the threads on the next attempt when the first attempt fails', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const github = fakeGitHub()
  const {workflow, instances} = fakeCheckRunWorkflow()
  vi.spyOn(workflow, 'create').mockRejectedValueOnce(new Error('Workflows is down'))

  await runReview(
    runParams({
      step: retryingStep,
      request: github.request,
      chat: answering([highFinding]),
      checkRunWorkflow: workflow,
    }),
  )

  expect([...instances.keys()]).toEqual(['thread-sync-check-run-31'])
  expect(warn).not.toHaveBeenCalledWith(
    'Could not queue the sync of the check run with the threads',
    expect.anything(),
  )
  warn.mockRestore()
})

// The one thread of the app is resolved, so the sync passes the check run.
const resolvedThreadRoutes = {[GRAPHQL]: () => threadsAnswer({isResolved: true})}

test('runReview queues its sync with the threads in a CheckRunWorkflow instance, and does not sync itself', async () => {
  const github = fakeGitHub(resolvedThreadRoutes)
  const {workflow, instances} = fakeCheckRunWorkflow()

  await runReview(
    runParams({
      request: github.request,
      chat: answering([highFinding]),
      checkRunWorkflow: workflow,
    }),
  )

  expect(github.sent(checkRunList(headSha))).toEqual([])
  expect(github.sent(CHECK_RUN).map(({body}) => body)).toEqual([
    expect.objectContaining({conclusion: 'failure', external_id: 'resolvable-findings'}),
  ])
  expect([...instances]).toEqual([
    [
      'thread-sync-check-run-31',
      {
        kind: 'thread-sync',
        installationId: 5,
        repositoryId: 9,
        owner: 'acme',
        name: 'repo',
        pullNumber: 7,
      },
    ],
  ])
})

test('runReview queues a sync that passes the check run and stores the resolved status', async () => {
  const github = fakeGitHub(resolvedThreadRoutes)
  const {workflow, instances} = fakeCheckRunWorkflow()
  const {reviewRunStore, runs} = storedRuns()

  await runReview(
    runParams({
      request: github.request,
      chat: answering([highFinding]),
      reviewRunStore,
      checkRunWorkflow: workflow,
    }),
  )
  await runQueuedWork({instances, request: github.request, reviewRunStore})

  expect(github.sent(CHECK_RUN).at(-1)?.body).toMatchObject({conclusion: 'success'})
  expect([...runs.values()]).toEqual([
    finishedRun({status: 'resolved', reportedFindingCount: 1, highestReportedSeverity: 'high'}),
  ])
})

test('runReview after a restart that follows the step queue sync with threads queues one sync', async () => {
  const github = fakeGitHub(resolvedThreadRoutes)
  const steps = durableSteps()
  const {workflow, instances} = fakeCheckRunWorkflow()
  const create = vi.spyOn(workflow, 'create')
  const params = {
    request: github.request,
    chat: answering([highFinding]),
    checkRunWorkflow: workflow,
  }

  await runReview(runParams({...params, step: steps.run('queue sync with threads')})).catch(
    () => null,
  )
  await runReview(runParams({...params, step: steps.run()}))

  expect(create).toHaveBeenCalledOnce()
  expect([...instances.keys()]).toEqual(['thread-sync-check-run-31'])
})

test('runReview queues the sync that passes the check run when it has no stored run', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const github = fakeGitHub(resolvedThreadRoutes)
  const {workflow, instances} = fakeCheckRunWorkflow()
  const {reviewRunStore, runs} = storedRuns()
  vi.spyOn(reviewRunStore, 'start').mockRejectedValue(new Error('D1 is down'))

  await runReview(
    runParams({
      request: github.request,
      chat: answering([highFinding]),
      reviewRunStore,
      checkRunWorkflow: workflow,
    }),
  )
  await runQueuedWork({instances, request: github.request, reviewRunStore})

  expect(github.sent(CHECK_RUN).at(-1)?.body).toMatchObject({conclusion: 'success'})
  expect(runs).toEqual(new Map())
  warn.mockRestore()
})

test('runReview adds the run to the summary comment', async () => {
  const github = fakeGitHub()

  await runReview(runParams({request: github.request, chat: answering([highFinding])}))

  const {body} = commentBodySchema.parse(github.sent(NEW_ISSUE_COMMENT)[0].body)
  expect(body).toContain(`<!-- revision-city:run 31 ${headSha} `)
  expect(body).toContain('### `aaaaaaa`: 1 finding, cost $')
  expect(body).toMatch(
    /^- \*\*high\*\* `src\/a\.ts:2` \(security\): Bug <!-- revision-city:finding [0-9a-f]{16} -->$/m,
  )
  expect(body).not.toContain('### Findings')
})

test('runReview shows a finding as resolved in the summary comment when its thread is', async () => {
  const [posted] = await postedComments()
  const github = fakeGitHub({
    [GRAPHQL]: () => ({
      data: {
        repository: {
          pullRequest: {
            reviewThreads: {
              pageInfo: {hasNextPage: false, endCursor: null},
              nodes: [
                {
                  isResolved: true,
                  isOutdated: true,
                  resolvedBy: {login: 'maintainer'},
                  comments: {nodes: [{body: posted.body, author: {login: 'revisioncity'}}]},
                },
              ],
            },
          },
        },
      },
    }),
  })

  await runReview(runParams({request: github.request, chat: answering([highFinding])}))

  const {body} = commentBodySchema.parse(github.sent(NEW_ISSUE_COMMENT)[0].body)
  expect(body).toContain('- ~~**high** `src/a.ts:2` (security): Bug~~ (resolved) <!-- ')
})

test('runReview retries the summary comment, then only warns', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const github = fakeGitHub({
    [NEW_ISSUE_COMMENT]: () => {
      throw new Error('GitHub is down')
    },
  })

  await runReview(runParams({request: github.request, step: retryingStep}))

  expect(github.sent(NEW_ISSUE_COMMENT)).toHaveLength(2)
  expect(github.sent(CHECK_RUN)).toEqual([
    expect.objectContaining({body: expect.objectContaining({conclusion: 'success'})}),
  ])
  expect(warn).toHaveBeenCalledWith(
    'Could not update the summary comment',
    expect.objectContaining({runId, error: 'Error: GitHub is down'}),
  )
  warn.mockRestore()
})

test('runReview waits for a run that holds the summary comment lock, then only warns', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const github = fakeGitHub()
  const summaryCommentLock = createMemorySummaryCommentLock()
  await summaryCommentLock.acquire({pullRequest: 'acme/repo#7', holder: 'check-run:30'})

  await runReview(runParams({request: github.request, step: retryingStep, summaryCommentLock}))

  expect(github.sent(ISSUE_COMMENTS)).toEqual([])
  expect(warn).toHaveBeenCalledWith(
    'Could not update the summary comment',
    expect.objectContaining({runId, error: 'Error: Another run is editing the summary comment'}),
  )
  warn.mockRestore()
})

test('runReview keeps the check red when GitHub refuses the inline comments', async () => {
  let reviews = 0
  const github = fakeGitHub({
    [REVIEWS]: () => {
      reviews += 1
      if (reviews === 1) {
        throw new GitHubApiError(422, 'Unprocessable')
      }
      return {id: 1}
    },
  })

  const {reviewRunStore, runs} = storedRuns()
  const {workflow, instances} = fakeCheckRunWorkflow()

  await runReview(
    runParams({
      request: github.request,
      chat: answering([highFinding]),
      reviewRunStore,
      checkRunWorkflow: workflow,
    }),
  )

  expect(github.sent(CHECK_RUN)).toHaveLength(1)
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({external_id: 'failed'})
  expect(instances).toEqual(new Map())
  expect([...runs.values()]).toEqual([
    finishedRun({status: 'failed', reportedFindingCount: 1, highestReportedSeverity: 'high'}),
  ])
})

test('runReview passes the check and posts nothing when there are no findings', async () => {
  const github = fakeGitHub()
  const {reviewRunStore, runs} = storedRuns()

  await runReview(runParams({request: github.request, reviewRunStore}))

  expect(github.sent(REVIEWS)).toEqual([])
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({
    conclusion: 'success',
    output: {title: 'No findings'},
  })
  expect([...runs.values()]).toEqual([finishedRun({status: 'passed'})])
})

test('runReview fails the check when a file has a diff line that is too long', async () => {
  const github = fakeGitHub({
    [FILES]: () => [changedFile('data.json', `@@ -1,1 +1,1 @@\n+${'x'.repeat(5001)}`)],
  })

  await runReview(runParams({request: github.request}))

  const body = github.sent(CHECK_RUN)[0].body
  expect(body).toMatchObject({
    conclusion: 'failure',
    output: {title: '1 file with a too-long line'},
  })
  expect(body).toMatchObject({external_id: 'failed'})
})

const failingLog: LogWideEvent = () => {
  throw new Error('The log is down')
}

test.each<{name: string; routes: Record<string, Route>; conclusion: string}>([
  {name: 'passes', routes: {}, conclusion: 'success'},
  {
    name: 'fails',
    routes: {
      [FILES]: () => {
        throw new Error('GitHub is down')
      },
    },
    conclusion: 'failure',
  },
])(
  'runReview completes the check run once when the review $name and logging fails',
  async ({routes, conclusion}) => {
    const github = fakeGitHub(routes)

    await runReview(runParams({request: github.request, log: failingLog})).catch(() => {})

    expect(github.sent(CHECK_RUN)).toEqual([
      expect.objectContaining({body: expect.objectContaining({conclusion})}),
    ])
  },
)

const logFailingStep: RunStep = async (name, run) => {
  if (name.startsWith('log ')) {
    throw new Error('The step failed')
  }
  return run({attempt: 1, isLastAttempt: true})
}

test('runReview completes the check run once when a log step fails', async () => {
  const github = fakeGitHub()

  await runReview(runParams({request: github.request, step: logFailingStep}))

  expect(github.sent(CHECK_RUN)).toEqual([
    expect.objectContaining({body: expect.objectContaining({conclusion: 'success'})}),
  ])
})

test('runReview does not post a finding that the reviewer did not check', async () => {
  const github = fakeGitHub()
  const chat = answering([{...highFinding, checked: false}])

  await runReview(runParams({request: github.request, chat}))

  expect(github.sent(REVIEWS)).toEqual([])
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({
    conclusion: 'success',
    output: {title: '1 unchecked finding'},
  })
  // Every reviewer flagged the same line, so the check run lists it once.
  expect(checkRunText(github.sent(CHECK_RUN)[0].body)).toBe(
    [
      '### Not checked, so not posted',
      '',
      '- **high** `src/a.ts:2` (security): Bug',
      ...COST_LINES,
    ].join('\n'),
  )
})

test('runReview reuses saved chunk reviews in the same installation', async () => {
  const store = createMemoryChunkReviewStore()
  const chat = answering([highFinding])
  await runReview(runParams({store, chat}))
  chat.mockClear()

  await runReview(runParams({store, chat}))
  expect(chat).not.toHaveBeenCalled()

  await runReview(runParams({store, chat, installationId: 6}))
  expect(chat).toHaveBeenCalledTimes(CALLS_WITH_CHECKED_FINDING)
})

test('runReview reviews the current head when a label asked for the review', async () => {
  const github = fakeGitHub({
    [PULL]: () => movedPull,
    [`GET /repos/acme/repo/git/trees/${movedSha}?recursive=1`]: () => ({
      sha: 'tree',
      truncated: false,
      tree: [],
    }),
  })

  await runReview(
    runParams({request: github.request, label: 'Revision City', chat: answering([highFinding])}),
  )

  expect(github.sent(CHECK_RUNS)[0].body).toMatchObject({head_sha: movedSha})
  expect(github.sent(REVIEWS)[0].body).toMatchObject({commit_id: movedSha})
})

test('runReview reviews the current head when a user reran the check', async () => {
  const github = fakeGitHub({
    [PULL]: () => movedPull,
    [`GET /repos/acme/repo/git/trees/${movedSha}?recursive=1`]: () => ({
      sha: 'tree',
      truncated: false,
      tree: [],
    }),
  })

  await runReview(runParams({request: github.request, rerun: true, chat: answering([])}))

  expect(github.sent(LABEL)).toHaveLength(0)
  expect(github.sent(CHECK_RUNS)[0].body).toMatchObject({head_sha: movedSha})
})

test('runReview removes the label that asked for the review, and continues when that fails', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const github = fakeGitHub({
    [LABEL]: () => {
      throw new Error('label not found')
    },
  })

  await runReview(runParams({request: github.request, label: 'Revision City'}))

  expect(github.sent(LABEL)).toHaveLength(1)
  expect(warn).toHaveBeenCalledWith(
    'Could not remove the review label',
    expect.objectContaining({runId, error: 'Error: label not found'}),
  )
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({conclusion: 'success'})
  warn.mockRestore()
})

test.each([
  {name: 'closed', pull: {...openPull, state: 'closed'}},
  {name: 'on another head', pull: movedPull},
])('runReview stops before the check run when the pull request is $name', async ({pull}) => {
  const github = fakeGitHub({[PULL]: () => pull})
  const {step, names} = recordingStep()
  const {reviewRunStore, runs} = storedRuns()

  await runReview(runParams({step, request: github.request, reviewRunStore}))

  expect(names).toEqual(['start', 'log skipped run'])
  expect(github.sent(CHECK_RUNS)).toEqual([])
  expect(runs.size).toBe(0)
})

test('runReview stops reviewing and marks the check neutral when the head moves', async () => {
  const github = fakeGitHub({[PULL]: pullReads(openPull, movedPull)})
  const chat = answering([highFinding])
  const {reviewRunStore, runs} = storedRuns()

  await runReview(runParams({request: github.request, chat, reviewRunStore}))

  expect(chat).not.toHaveBeenCalled()
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({
    conclusion: 'neutral',
    output: {title: 'The pull request changed during the review'},
  })
  expect([...runs.values()]).toEqual([finishedRun({status: 'superseded'})])
})

test('runReview posts nothing when the head moves before the review is posted', async () => {
  const github = fakeGitHub({[PULL]: pullReads(openPull, openPull, openPull, movedPull)})
  const {reviewRunStore, runs} = storedRuns()

  await runReview(
    runParams({request: github.request, chat: answering([highFinding]), reviewRunStore}),
  )

  expect(github.sent(REVIEWS)).toEqual([])
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({conclusion: 'neutral'})
  expect([...runs.values()]).toEqual([finishedRun({status: 'superseded'})])
})

test('runReview fails the check run and throws when a step after the start fails', async () => {
  const github = fakeGitHub({
    [FILES]: () => {
      throw new Error('GitHub is down for @someone')
    },
  })
  const {step, names} = recordingStep()
  const {reviewRunStore, runs} = storedRuns()

  await expect(
    runReview(runParams({step, request: github.request, reviewRunStore})),
  ).rejects.toThrow('GitHub is down')

  expect(names).toEqual([
    'start',
    'store run start',
    'read pull request and guides',
    'log error run',
    'report failure',
    'store run finish',
  ])
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({
    conclusion: 'failure',
    output: {title: 'The review failed', summary: 'Error: GitHub is down for @​someone'},
  })
  expect([...runs.values()]).toEqual([finishedRun({status: 'failed'})])
})

// Tries a failed step again as the Workflow does: as often as the config of
// the step lets it.
const workflowRetries: DurableStep = {
  do: async (_name, config, run) => {
    const tryAttempt = async (attempt: number): ReturnType<typeof run> =>
      run({attempt}).catch((error: unknown) => {
        if (attempt > (config.retries?.limit ?? 0)) {
          throw error
        }
        return tryAttempt(attempt + 1)
      })
    return tryAttempt(1)
  },
}

test('runReview fails the check run when GitHub answers again after more retries than a review step gets', async () => {
  const stepRetries = 3
  const outageAttempts = 5 * (stepRetries + 1)
  const github = fakeGitHub({
    [FILES]: () => {
      throw new Error('GitHub is down')
    },
    [CHECK_RUN]: () => {
      if (github.sent(CHECK_RUN).length <= outageAttempts) {
        throw new Error('The check run update failed')
      }
      return {}
    },
  })
  const step = createRunStep({
    step: workflowRetries,
    config: {retries: {limit: stepRetries, delay: '30 seconds'}},
  })

  await expect(runReview(runParams({step, request: github.request}))).rejects.toThrow(
    'GitHub is down',
  )

  expect(github.sent(CHECK_RUN)).toHaveLength(outageAttempts + 1)
  expect(github.sent(CHECK_RUN).at(-1)?.body).toMatchObject({
    conclusion: 'failure',
    output: {title: 'The review failed'},
  })
})

// GitHub creates the check run, and the answer does not reach the Worker.
const lostCreate = () => {
  throw new Error('The connection closed')
}

// After a create, GitHub lists the run's check run in progress.
const runCheckRunsAfter = (creates: number) => ({
  check_runs: creates > 0 ? [{id: 31, status: 'in_progress', external_id: runId}] : [],
})

test('runReview completes the check run that a start attempt created and lost, and creates no second one', async () => {
  const github = fakeGitHub({
    [CHECK_RUNS]: lostCreate,
    [runCheckRuns(headSha)]: () => runCheckRunsAfter(github.sent(CHECK_RUNS).length),
  })
  const step = createRunStep({
    step: workflowRetries,
    config: {retries: {limit: 3, delay: '30 seconds'}},
  })

  await runReview(runParams({step, request: github.request}))

  expect(github.sent(CHECK_RUNS)).toHaveLength(1)
  expect(github.sent(CHECK_RUN)).toEqual([
    expect.objectContaining({body: expect.objectContaining({conclusion: 'success'})}),
  ])
})

test('runReview fails the check run that the last start attempt created and lost', async () => {
  const stepRetries = 3
  const github = fakeGitHub({
    // The start attempts before the last fail before GitHub acts.
    [PULL]: () => {
      if (github.sent(PULL).length <= stepRetries) {
        throw new Error('GitHub is down')
      }
      return openPull
    },
    [CHECK_RUNS]: lostCreate,
    [runCheckRuns(headSha)]: () => runCheckRunsAfter(github.sent(CHECK_RUNS).length),
  })
  const step = createRunStep({
    step: workflowRetries,
    config: {retries: {limit: stepRetries, delay: '30 seconds'}},
  })

  await expect(runReview(runParams({step, request: github.request}))).rejects.toThrow(
    'The connection closed',
  )

  expect(github.sent(CHECK_RUNS)).toHaveLength(1)
  expect(github.sent(CHECK_RUN)).toEqual([
    expect.objectContaining({
      body: expect.objectContaining({
        conclusion: 'failure',
        output: {title: 'The review could not start', summary: 'Error: The connection closed'},
      }),
    }),
  ])
})

const failWrite = async () => {
  throw new Error('D1 is down')
}

const failingReviewRunStore: ReviewRunStore = {
  start: failWrite,
  finish: failWrite,
  setStatusByCheckRunId: failWrite,
  listLatest: failWrite,
}

// Fails each step that stores the review run.
const failingStoreRunStep: RunStep = async (name, run) => {
  if (name.startsWith('store run ')) {
    throw new Error('The step failed')
  }
  return run({attempt: 1, isLastAttempt: true})
}

// The check run of a review with a working store.
async function expectedCheckRun(routes: Record<string, Route> = {}) {
  const github = fakeGitHub(routes)
  await runReview(runParams({request: github.request, chat: answering([highFinding])}))
  return {created: github.sent(CHECK_RUNS), completed: github.sent(CHECK_RUN)}
}

test('runReview completes the same check run when each write of the review run fails, and warns', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const expected = await expectedCheckRun()
  const github = fakeGitHub()

  await runReview(
    runParams({
      step: retryingStep,
      request: github.request,
      chat: answering([highFinding]),
      reviewRunStore: failingReviewRunStore,
    }),
  )

  expect({created: github.sent(CHECK_RUNS), completed: github.sent(CHECK_RUN)}).toEqual(expected)
  expect(warn).toHaveBeenCalledWith(
    'Could not store the review run',
    expect.objectContaining({runId, error: 'Error: D1 is down'}),
  )
  expect(
    warn.mock.calls.filter(([message]) => message === 'Could not store the review run'),
  ).toHaveLength(2)
  warn.mockRestore()
})

test('runReview and its queued sync pass the check run when each write of the review run fails, and warn', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const github = fakeGitHub(resolvedThreadRoutes)
  const {workflow, instances} = fakeCheckRunWorkflow()

  await runReview(
    runParams({
      step: retryingStep,
      request: github.request,
      chat: answering([highFinding]),
      reviewRunStore: failingReviewRunStore,
      checkRunWorkflow: workflow,
    }),
  )
  await runQueuedWork({
    instances,
    request: github.request,
    reviewRunStore: failingReviewRunStore,
    step: retryingStep,
  })

  expect(github.sent(CHECK_RUN).map(({body}) => body)).toEqual([
    expect.objectContaining({conclusion: 'failure'}),
    expect.objectContaining({conclusion: 'success'}),
  ])
  // The start and the finish.
  expect(
    warn.mock.calls.filter(([message]) => message === 'Could not store the review run'),
  ).toHaveLength(2)
  expect(warn).toHaveBeenCalledWith(
    'Could not store the review run status',
    expect.objectContaining({checkRunId: 31, status: 'resolved'}),
  )
  warn.mockRestore()
})

test('runReview completes the same check run when a step of the review run fails', async () => {
  const expected = await expectedCheckRun()
  const github = fakeGitHub()

  await runReview(
    runParams({
      step: failingStoreRunStep,
      request: github.request,
      chat: answering([highFinding]),
    }),
  )

  expect({created: github.sent(CHECK_RUNS), completed: github.sent(CHECK_RUN)}).toEqual(expected)
})

test('runReview tries a review step again when a model call fails for a temporary reason', async () => {
  const github = fakeGitHub()
  const chat = answering([])
  chat.mockRejectedValueOnce(new OpenRouterError('OpenRouter returned 503: busy', true))

  await runReview(runParams({step: retryingStep, request: github.request, chat}))

  // The second attempt reads the saved answers and asks again only for the
  // review that failed.
  expect(chat).toHaveBeenCalledTimes(REVIEWERS.length + 1)
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({conclusion: 'success'})
})

test('runReview does not try a review step again when OpenRouter refuses a request', async () => {
  const github = fakeGitHub()
  const chat = answering([])
  chat.mockRejectedValueOnce(new OpenRouterError('OpenRouter returned 402: no credits', false))

  await runReview(runParams({step: retryingStep, request: github.request, chat}))

  expect(chat).toHaveBeenCalledTimes(REVIEWERS.length)
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({
    conclusion: 'failure',
    output: {title: '1 failed chunk review'},
  })
})

test('runReview reports a chunk review whose model call fails on the last attempt', async () => {
  const github = fakeGitHub()
  const chat = answering([])
  chat.mockRejectedValueOnce(new OpenRouterError('OpenRouter returned 503: busy', true))

  await runReview(runParams({request: github.request, chat}))

  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({
    conclusion: 'failure',
    output: {title: '1 failed chunk review'},
  })
})

test('runReview lists the files that it left out, but not the files that it skips', async () => {
  const longPatch = ['@@ -1,1 +1,1600 @@', ...Array.from({length: 1600}, () => '+x')].join('\n')
  const widePatch = [
    '@@ -1,1 +1,1400 @@',
    ...Array.from({length: 1400}, () => `+${'x'.repeat(600)}`),
  ].join('\n')
  const github = fakeGitHub({
    [FILES]: () => [
      changedFile('image.png'),
      changedFile('generated.ts', longPatch),
      changedFile('src/a.ts', SMALL_PATCH),
      changedFile('wide.ts', widePatch),
      changedFile('bun.lock', SMALL_PATCH),
    ],
  })
  const chat = answering([])

  await runReview(runParams({request: github.request, chat}))

  expect(chat).toHaveBeenCalledTimes(REVIEWERS.length)
  expect(checkRunText(github.sent(CHECK_RUN)[0].body)).toBe(
    [
      '### Not reviewed',
      '',
      '- `image.png`: GitHub shows no text diff',
      '- `generated.ts`: the diff is longer than 1500 lines',
      '- `wide.ts`: over the review size limit',
      ...COST_LINES,
    ].join('\n'),
  )
})

test('runReview gives each reviewer the title, the description, and every file that the pull request changes', async () => {
  const github = fakeGitHub({
    [FILES]: () => [
      changedFile('src/a.ts', SMALL_PATCH),
      changedFile('image.png'),
      changedFile('bun.lock', SMALL_PATCH),
    ],
  })
  const chat = answering([])

  await runReview(runParams({request: github.request, chat}))

  expect(chat).toHaveBeenCalledTimes(REVIEWERS.length)
  expect(chat.mock.calls[0][0].messages[1]).toEqual({
    role: 'user',
    content: [
      'Pull request title: Add a widget',
      '',
      'Pull request description:',
      '<<<description',
      'Adds the widget that the settings page shows.',
      'description>>>',
      '',
      'Files that the pull request changes:',
      '- src/a.ts (modified)',
      '- image.png (modified)',
      '- bun.lock (modified)',
      '',
      'File: src/a.ts',
      '',
      '    1   ctx',
      '    2 + added',
    ].join('\n'),
  })
})

const blob = (text: string) => ({content: btoa(text), encoding: 'base64'})

test('runReview gives each reviewer the root guide and the nearest guide from the base commit', async () => {
  const github = fakeGitHub({
    [BASE_TREE]: () => ({
      sha: 'base-tree',
      truncated: false,
      tree: [
        {path: 'AGENTS.md', type: 'blob', sha: 'root-guide'},
        {path: 'src/AGENTS.md', type: 'blob', sha: 'src-guide'},
        {path: 'docs/AGENTS.md', type: 'blob', sha: 'docs-guide'},
      ],
    }),
    'GET /repos/acme/repo/git/blobs/root-guide': () => blob('Use bun.\n'),
    'GET /repos/acme/repo/git/blobs/src-guide': () => blob('Test each export.'),
  })
  const chat = answering([])

  await runReview(runParams({request: github.request, chat}))

  const system = chat.mock.calls[0][0].messages[0].content
  expect(system).toContain('They come from the base branch')
  expect(
    system.endsWith('Guide: AGENTS.md\n\nUse bun.\n\nGuide: src/AGENTS.md\n\nTest each export.'),
  ).toBe(true)
})

test('runReview gives no guides when the pull request targets another branch', async () => {
  const github = fakeGitHub({
    [PULL]: () => ({...openPull, base: {...openPull.base, ref: 'release'}}),
  })
  const chat = answering([])

  await runReview(runParams({request: github.request, chat}))

  expect(chat).toHaveBeenCalledTimes(REVIEWERS.length)
  expect(chat.mock.calls[0][0].messages[0].content).not.toContain('Guide:')
  expect(github.sent(BASE_TREE)).toHaveLength(0)
})

test('runReview reviews without guides when it cannot read them', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const github = fakeGitHub({
    [BASE_TREE]: () => {
      throw new Error('GitHub is down')
    },
  })
  const chat = answering([])

  await runReview(runParams({request: github.request, chat}))

  expect(chat).toHaveBeenCalledTimes(REVIEWERS.length)
  expect(chat.mock.calls[0][0].messages[0].content).not.toContain('Guide:')
  expect(warn).toHaveBeenCalledWith('Could not read the repository guides', {
    error: 'Error: GitHub is down',
  })
  warn.mockRestore()
})

test('runReview reads the guides again after a failed read before the last attempt', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  let baseTreeReads = 0
  const github = fakeGitHub({
    [BASE_TREE]: () => {
      baseTreeReads += 1
      if (baseTreeReads === 1) {
        throw new GitHubApiError(502, 'Bad Gateway')
      }
      return {
        sha: 'base-tree',
        truncated: false,
        tree: [{path: 'AGENTS.md', type: 'blob', sha: 'root-guide'}],
      }
    },
    'GET /repos/acme/repo/git/blobs/root-guide': () => ({
      content: btoa('Use bun.'),
      encoding: 'base64',
    }),
  })
  const chat = answering([])

  await runReview(runParams({step: retryingStep, request: github.request, chat}))

  expect(baseTreeReads).toBe(2)
  expect(chat.mock.calls[0][0].messages[0].content).toContain('Guide: AGENTS.md')
  expect(warn).not.toHaveBeenCalledWith('Could not read the repository guides', expect.anything())
  warn.mockRestore()
})

test('runReview reviews without guides when the last attempt cannot read them', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const github = fakeGitHub({
    [BASE_TREE]: () => {
      throw new GitHubApiError(502, 'Bad Gateway')
    },
  })
  const chat = answering([])

  await runReview(runParams({step: retryingStep, request: github.request, chat}))

  expect(github.sent(BASE_TREE)).toHaveLength(2)
  expect(chat).toHaveBeenCalledTimes(REVIEWERS.length)
  expect(chat.mock.calls[0][0].messages[0].content).not.toContain('Guide:')
  expect(warn).toHaveBeenCalledWith('Could not read the repository guides', {
    error: 'Error: Bad Gateway',
  })
  warn.mockRestore()
})

test('runReview reviews at most 150 chunks, in steps, and loads the head tree once', async () => {
  const files = Array.from({length: 151}, (_, index) => changedFile(`src/${index}.ts`, SMALL_PATCH))
  const github = fakeGitHub({
    [FILES]: () => files.slice(0, 100),
    [FILES_PAGE_2]: () => files.slice(100),
  })
  const {step, names} = recordingStep()
  const chat = answering([])

  await runReview(runParams({step, request: github.request, chat}))

  expect(chat).toHaveBeenCalledTimes(150 * REVIEWERS.length)
  expect(names.filter((name) => name.startsWith('review '))).toHaveLength(150)
  expect(names).toContain('review 150 of 150')
  expect(github.sent(TREE)).toHaveLength(1)
  expect(checkRunText(github.sent(CHECK_RUN)[0].body)).toContain(
    '- `src/150.ts`: over the review size limit',
  )
})

// One character above U+00FF makes V8 store the whole string with 2 bytes for
// each character. The title, the body, the count of findings, and each part
// of the proof are over their limits, and the suggestion is at its limit.
const text = (length: number) => '\u0101'.repeat(length)

test.each<RunReviewParams['engine']>(['tool-loop', 'shadow'])(
  'runReview with %s keeps each step result under 1 MiB when each answer is at the finding limits',
  async (engine) => {
    const finding = {
      severity: 'critical',
      title: text(300),
      body: text(4000),
      checked: true,
      label: 2,
      suggestion: text(3000),
    }
    const quote = {claim: text(300), path: text(300), quote: text(700)}
    const github = fakeGitHub({
      [FILES]: () => [changedFile('src/a.ts', SMALL_PATCH), changedFile('src/b.ts', SMALL_PATCH)],
    })
    const {step, results} = recordingStep()
    const answer = JSON.stringify({
      findings: Array.from({length: 25}, () => finding),
      confirmed: true,
      proof: Array.from({length: 8}, () => quote),
      conclusion: `a.ts b.ts ${text(1600)}`,
    })
    const chat = vi.fn<Chat>(async () => ({content: answer, toolCalls: [], usage}))

    await runReview(
      runParams({
        step,
        request: github.request,
        chat,
        engine,
        reviewAgent: agentAnswering([], answer),
      }),
    )

    const sizes = [...results.values()].map((result) => serialize(result).byteLength)
    expect(Math.max(...sizes)).toBeLessThan(2 ** 20)
  },
)

test('runReview loads the head tree again after a failed load', async () => {
  let treeReads = 0
  const github = fakeGitHub({
    [TREE]: () => {
      treeReads += 1
      if (treeReads === 1) {
        throw new Error('tree unavailable')
      }
      return {sha: 'tree', truncated: false, tree: []}
    },
  })
  await runReview(runParams({step: retryingStep, request: github.request}))

  expect(treeReads).toBe(2)
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({conclusion: 'success'})
})

function recordingLog() {
  const events: WideEvent[] = []
  const log: LogWideEvent = (event) => {
    events.push(event)
  }
  const named = (name: string) => events.filter(({event}) => event === name)
  return {log, named}
}

test('runReview logs one run event with the outcome and counts of the review', async () => {
  const {log, named} = recordingLog()

  await runReview(runParams({chat: answering([highFinding]), log}))

  expect(named('review run')).toEqual([
    expect.objectContaining({
      runId,
      checkRunId: 31,
      repository: 'acme/repo',
      installationId: 5,
      pullNumber: 7,
      headSha,
      model: 'vendor/model',
      outcome: 'failure',
      chunkReviewCount: REVIEWERS.length,
      cachedCount: 0,
      failedChunkReviewCount: 0,
      reportedCount: 1,
      postedCount: 1,
    }),
  ])
  expect(named('model call')).toHaveLength(CALLS_WITH_CHECKED_FINDING)
  expect(named('model call')[0]).toMatchObject({
    runId,
    checkRunId: 31,
    pullNumber: 7,
    headSha,
    step: 1,
    attempt: 1,
    outcome: 'success',
    costUsd: usage.costUsd,
  })
})

test('runReview logs the model calls of each attempt of a review step with that attempt', async () => {
  const {log, named} = recordingLog()
  const chat = answering([])
  chat.mockRejectedValueOnce(new OpenRouterError('OpenRouter returned 503: busy', true))

  await runReview(runParams({step: retryingStep, chat, log}))

  expect(named('model call').map(({step, attempt, outcome}) => [step, attempt, outcome])).toEqual([
    [1, 1, 'error'],
    ...REVIEWERS.slice(1).map(() => [1, 1, 'success']),
    [1, 2, 'success'],
  ])
})

const readyAgent = (): ReviewAgent => ({
  ask: async () => ({
    status: 'done',
    text: 'ready',
    model: 'vendor/agent-model',
    toolCalls: 1,
    inputTokens: 12,
    outputTokens: 3,
    reasoningTokens: 0,
    cachedInputTokens: 0,
    costUsd: 0.0002,
  }),
})

test('runReview sends one probe to the review agent in a step and logs it with the run fields', async () => {
  const github = fakeGitHub()
  const {log, named} = recordingLog()
  const {step, names} = recordingStep()

  await runReview(runParams({step, request: github.request, log, reviewAgent: readyAgent()}))

  expect(names.filter((name) => name === 'probe review agent')).toHaveLength(1)
  expect(named('review agent probe')).toEqual([
    expect.objectContaining({
      runId,
      repository: 'acme/repo',
      pullNumber: 7,
      headSha,
      checkRunId: 31,
      outcome: 'success',
      answer: 'ready',
      agentModel: 'vendor/agent-model',
      toolCalls: 1,
      costUsd: 0.0002,
    }),
  ])
  // The tools of the probe and of the chunk reviews read one snapshot of the head.
  expect(github.sent(TREE)).toHaveLength(1)
  expect(named('review run')).toEqual([expect.objectContaining({outcome: 'success'})])
})

test('runReview sends no probe when it has no review agent, or when it skips the run', async () => {
  const {log, named} = recordingLog()
  const closed = fakeGitHub({[PULL]: () => ({state: 'closed', head: {sha: headSha}})})

  await runReview(runParams({log}))
  await runReview(runParams({request: closed.request, log, reviewAgent: readyAgent()}))

  expect(named('review agent probe')).toEqual([])
})

test('runReview passes the check when the probe step fails', async () => {
  const github = fakeGitHub()
  const recording = recordingStep()
  const step: RunStep = async (name, run) => {
    if (name === 'probe review agent') {
      throw new Error('The step timed out')
    }
    return recording.step(name, run)
  }

  await runReview(runParams({request: github.request, step, reviewAgent: readyAgent()}))

  expect(github.sent(CHECK_RUN).at(-1)?.body).toMatchObject({conclusion: 'success'})
})

test('runReview with the harness asks the review agent for each chunk review and check, and sends no probe', async () => {
  const github = fakeGitHub()
  const {log, named} = recordingLog()
  const {step, names} = recordingStep()
  const chat = answering([])
  const agent = agentAnswering([highFinding])

  await runReview(
    runParams({step, request: github.request, chat, log, engine: 'harness', reviewAgent: agent}),
  )

  expect(chat).not.toHaveBeenCalled()
  expect(agent.ask).toHaveBeenCalledTimes(CALLS_WITH_CHECKED_FINDING)
  expect(names).not.toContain('probe review agent')
  expect(named('review agent probe')).toEqual([])
  expect(named('agent call')).toEqual(
    Array.from({length: CALLS_WITH_CHECKED_FINDING}, () =>
      expect.objectContaining({
        runId,
        headSha,
        checkRunId: 31,
        step: 1,
        attempt: 1,
        outcome: 'success',
      }),
    ),
  )
  expect(github.sent(REVIEWS)).toHaveLength(1)
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({conclusion: 'failure'})
})

test('runReview with the harness fails the check run when the Worker has no review agent', async () => {
  const github = fakeGitHub()
  const chat = answering([])

  await expect(
    runReview(runParams({request: github.request, chat, engine: 'harness'})),
  ).rejects.toThrow('REVIEW_ENGINE is harness, but the Worker has no REVIEW_AGENT binding')

  expect(chat).not.toHaveBeenCalled()
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({
    conclusion: 'failure',
    output: {title: 'The review failed', summary: expect.stringContaining('REVIEW_AGENT')},
  })
})

test('runReview with the harness tries a review step again when the call to the agent fails', async () => {
  const github = fakeGitHub()
  const agent = agentAnswering([])
  agent.ask.mockRejectedValueOnce(new Error('Durable Object reset'))

  await runReview(
    runParams({step: retryingStep, request: github.request, engine: 'harness', reviewAgent: agent}),
  )

  expect(agent.ask).toHaveBeenCalledTimes(REVIEWERS.length + 1)
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({conclusion: 'success'})
})

test('runReview with the harness does not try a review step again when the agent gives up', async () => {
  const github = fakeGitHub()
  const agent = agentAnswering([])
  agent.ask.mockResolvedValueOnce({
    status: 'unanswered',
    reason: 'Model unavailable',
    model: 'vendor/agent-model',
    toolCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cachedInputTokens: 0,
    costUsd: 0,
  })

  await runReview(
    runParams({step: retryingStep, request: github.request, engine: 'harness', reviewAgent: agent}),
  )

  expect(agent.ask).toHaveBeenCalledTimes(REVIEWERS.length)
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({
    conclusion: 'failure',
    output: {title: '1 failed chunk review'},
  })
})

const mediumFinding = {...highFinding, severity: 'medium', title: 'Smell'}

// Each reviewer reports 2 findings on 2 lines. Each agent call costs $0.01:
// one call reviews and one call checks each finding, so 3 calls for each of
// the 3 reviewers.
const SHADOW_NOTE_OF_TWO =
  'Shadow review through the harness, not posted: 2 findings, 0 failed chunk reviews, cost $0.0900.'

// Runs a step of the shadow with `before` first, so a test can change GitHub
// between the posted review and the shadow.
function shadowStep(before: () => void) {
  const recording = recordingStep()
  const step: RunStep = async (name, run) => {
    if (name.startsWith('shadow review ')) {
      before()
    }
    return recording.step(name, run)
  }
  return {...recording, step}
}

// Keeps the summary comment that a run posts, so that a later step can read
// and edit it.
function summaryCommentRoutes() {
  let body: string | undefined
  const keep = ({body: sent}: RecordedRequest) => {
    body = commentBodySchema.parse(sent).body
    return {}
  }
  const routes: Record<string, Route> = {
    [ISSUE_COMMENTS]: () =>
      body === undefined ? [] : [{id: 9, body, user: {login: APP_BOT_LOGIN}}],
    [NEW_ISSUE_COMMENT]: keep,
    [SUMMARY_COMMENT]: keep,
  }
  return {routes, body: () => body}
}

const runWith = async (engine: RunReviewParams['engine']) => {
  const comment = summaryCommentRoutes()
  const github = fakeGitHub(comment.routes)
  await runReview(
    runParams({
      request: github.request,
      chat: answering([highFinding]),
      engine,
      reviewAgent: agentAnswering([mediumFinding, {...highFinding, label: 1}]),
    }),
  )
  return {writes: github.writes(), comment: comment.body()}
}

test('runReview with the shadow posts the same review, check run and summary comment as with the tool loop', async () => {
  const toolLoop = await runWith('tool-loop')
  const shadow = await runWith('shadow')

  expect(toolLoop.writes.map(({method, path}) => `${method} ${path}`)).toEqual(
    expect.arrayContaining([CHECK_RUNS, CHECK_RUN, REVIEWS, NEW_ISSUE_COMMENT]),
  )
  const posted = shadow.writes.slice(0, toolLoop.writes.length)
  expect(JSON.stringify(posted)).toBe(JSON.stringify(toolLoop.writes))
  // After the posted review, the shadow only adds its note to the summary comment.
  const added = shadow.writes.slice(toolLoop.writes.length)
  expect(added.map(({method, path}) => `${method} ${path}`)).toEqual([GRAPHQL, SUMMARY_COMMENT])
  expect(shadow.comment).toBe(
    toolLoop.comment?.replace('\n\n<details>', `\n\n${SHADOW_NOTE_OF_TWO}\n\n<details>`),
  )
})

test('runReview with the shadow reviews again through the agent after the run and sends no probe', async () => {
  const github = fakeGitHub()
  const {log, named} = recordingLog()
  const {step, names} = recordingStep()
  const chat = answering([highFinding])
  const agent = agentAnswering([mediumFinding])

  await runReview(
    runParams({step, request: github.request, chat, log, engine: 'shadow', reviewAgent: agent}),
  )

  expect(names).toEqual([
    'start',
    'store run start',
    'read pull request and guides',
    'review 1 of 1',
    'post findings',
    'complete check run',
    'store run finish',
    'queue sync with threads',
    'update summary comment',
    'log failure run',
    'shadow review 1 of 1',
    'log shadow review',
    'add shadow review to summary comment',
  ])
  expect(chat).toHaveBeenCalledTimes(CALLS_WITH_CHECKED_FINDING)
  expect(agent.ask).toHaveBeenCalledTimes(CALLS_WITH_CHECKED_FINDING)
  expect(named('review agent probe')).toEqual([])
  expect(named('agent call')).toEqual(
    Array.from({length: CALLS_WITH_CHECKED_FINDING}, () =>
      expect.objectContaining({runId, headSha, checkRunId: 31, shadow: true, step: 1, attempt: 1}),
    ),
  )
  expect(github.sent(CHECK_RUN)).toHaveLength(1)
  expect(github.sent(REVIEWS)).toHaveLength(1)
})

test('runReview with the shadow logs the numbers of both engines for each chunk review and for the run', async () => {
  const {log, named} = recordingLog()
  const chat = answering([highFinding])
  const agent = agentAnswering([mediumFinding])
  agent.ask.mockResolvedValueOnce({
    status: 'unanswered',
    reason: 'Model unavailable',
    model: 'vendor/agent-model',
    toolCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cachedInputTokens: 0,
    costUsd: 0,
  })

  const comment = summaryCommentRoutes()
  const {request} = fakeGitHub(comment.routes)

  await runReview(runParams({request, chat, log, engine: 'shadow', reviewAgent: agent}))

  expect(comment.body()).toContain(
    '\n\nShadow review through the harness, not posted: 1 finding, 1 failed chunk review, cost $0.0400.\n\n',
  )
  const toolLoop = {
    toolLoopFailed: false,
    toolLoopSaved: false,
    toolLoopCritical: 0,
    toolLoopHigh: 1,
    toolLoopMedium: 0,
    toolLoopChecked: 1,
    toolLoopUnchecked: 0,
    toolLoopCostUsd: 0.02,
    toolLoopDurationMs: expect.any(Number),
    toolLoopFindings: JSON.stringify([
      {severity: 'high', path: 'src/a.ts', endLine: 2, checked: true, title: 'Bug'},
    ]),
  }
  const harness = {
    harnessFailed: false,
    harnessSaved: false,
    harnessMedium: 1,
    harnessChecked: 1,
    harnessCostUsd: 0.02,
    harnessDurationMs: expect.any(Number),
    harnessFindings: JSON.stringify([
      {severity: 'medium', path: 'src/a.ts', endLine: 2, checked: true, title: 'Smell'},
    ]),
  }
  // The reviewers run at the same time, so any one of them can get the failed
  // answer, and the events come in the order the chunk reviews end.
  const chunkReviews = named('shadow chunk review')
  expect(chunkReviews).toHaveLength(REVIEWERS.length)
  expect(chunkReviews).toEqual(
    expect.arrayContaining(REVIEWERS.map(({id}) => expect.objectContaining({reviewer: id}))),
  )
  expect(chunkReviews.filter(({harnessFailed}) => harnessFailed)).toEqual([
    expect.objectContaining({
      runId,
      headSha,
      checkRunId: 31,
      path: 'src/a.ts',
      chunk: 1,
      ...toolLoop,
      harnessFailed: true,
      harnessError: expect.stringContaining('Model unavailable'),
      harnessMedium: 0,
      harnessCostUsd: 0,
      harnessFindings: '[]',
    }),
  ])
  expect(chunkReviews.filter(({harnessFailed}) => !harnessFailed)).toEqual(
    REVIEWERS.slice(1).map(() => expect.objectContaining({...toolLoop, ...harness})),
  )
  expect(named('shadow review')).toEqual([
    expect.objectContaining({
      runId,
      headSha,
      checkRunId: 31,
      outcome: 'done',
      chunkReviewCount: REVIEWERS.length,
      stepCount: 1,
      reviewedStepCount: 1,
      failedStepCount: 0,
      toolLoopAsked: REVIEWERS.length,
      toolLoopSaved: 0,
      toolLoopFailed: 0,
      toolLoopReportedCount: 1,
      harnessAsked: REVIEWERS.length,
      harnessSaved: 0,
      harnessFailed: 1,
      harnessReportedCount: 1,
      bothReportedCount: 1,
      toolLoopDurationMs: expect.any(Number),
      harnessDurationMs: expect.any(Number),
    }),
  ])
  const [run] = named('shadow review')
  expect(run.toolLoopCostUsd).toBeCloseTo(0.02 * REVIEWERS.length)
  expect(run.harnessCostUsd).toBeCloseTo(0.02 * (REVIEWERS.length - 1))
})

test('runReview with the shadow answers a re-run of the shadow from its saved chunk reviews', async () => {
  const {log, named} = recordingLog()
  const store = createMemoryChunkReviewStore()
  const agent = agentAnswering([mediumFinding])

  await runReview(runParams({store, log, engine: 'shadow', reviewAgent: agent}))
  await runReview(runParams({store, log, engine: 'shadow', reviewAgent: agent}))

  expect(agent.ask).toHaveBeenCalledTimes(CALLS_WITH_CHECKED_FINDING)
  expect(named('shadow review').at(-1)).toMatchObject({
    toolLoopAsked: 0,
    toolLoopSaved: REVIEWERS.length,
    harnessAsked: 0,
    harnessSaved: REVIEWERS.length,
    harnessCostUsd: 0,
  })
})

test('runReview with the shadow and no review agent reviews with the tool loop and skips the shadow', async () => {
  const github = fakeGitHub()
  const {log, named} = recordingLog()
  const {step, names} = recordingStep()

  await runReview(runParams({step, request: github.request, log, engine: 'shadow'}))

  expect(names).not.toContain('shadow review 1 of 1')
  expect(names).not.toContain('add shadow review to summary comment')
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({conclusion: 'success'})
  expect(named('shadow review')).toEqual([
    expect.objectContaining({
      outcome: 'skipped',
      reason: 'The Worker has no REVIEW_AGENT binding.',
      chunkReviewCount: REVIEWERS.length,
      stepCount: 1,
      reviewedStepCount: 0,
    }),
  ])
})

test('runReview with the shadow stops the shadow when the pull request gets a new head', async () => {
  let pull = openPull
  const comment = summaryCommentRoutes()
  const github = fakeGitHub({...comment.routes, [PULL]: () => pull})
  const {log, named} = recordingLog()
  const {step} = shadowStep(() => {
    pull = movedPull
  })
  const agent = agentAnswering([])

  await runReview(
    runParams({step, request: github.request, log, engine: 'shadow', reviewAgent: agent}),
  )

  expect(agent.ask).not.toHaveBeenCalled()
  expect(github.sent(CHECK_RUN)).toHaveLength(1)
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({conclusion: 'success'})
  expect(named('shadow chunk review')).toEqual([])
  expect(named('shadow review')).toEqual([
    expect.objectContaining({outcome: 'superseded', reviewedStepCount: 0, harnessAsked: 0}),
  ])
  expect(comment.body()).toContain('\n\nShadow review through the harness, not posted: no result.')
})

test('runReview with the shadow gives the cost of both engines for the chunk reviews of the steps that it reviewed', async () => {
  const comment = summaryCommentRoutes()
  const github = fakeGitHub({
    ...comment.routes,
    [FILES]: () => [changedFile('src/a.ts', SMALL_PATCH), changedFile('src/b.ts', SMALL_PATCH)],
  })
  const recording = recordingStep()
  const step: RunStep = async (name, run) => {
    if (name === 'shadow review 2 of 2') {
      throw new Error('The step timed out')
    }
    return recording.step(name, run)
  }

  await runReview(
    runParams({
      step,
      request: github.request,
      engine: 'shadow',
      reviewAgent: agentAnswering([mediumFinding]),
    }),
  )

  expect(recording.names).toContain('shadow review 1 of 2')
  expect(comment.body()).toContain(
    '\n\nShadow review through the harness, not posted, 3 of 6 chunk reviews: 1 finding, 0 failed chunk reviews, cost $0.0600. The tool loop cost $0.0300 for the same chunk reviews.\n\n',
  )
})

test('runReview with the shadow retries the note in the summary comment, then only warns', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const comment = summaryCommentRoutes()
  const github = fakeGitHub({
    ...comment.routes,
    [SUMMARY_COMMENT]: () => {
      throw new Error('GitHub is down')
    },
  })
  const {log, named} = recordingLog()

  await runReview(
    runParams({
      step: retryingStep,
      request: github.request,
      log,
      engine: 'shadow',
      reviewAgent: agentAnswering([]),
    }),
  )

  expect(github.sent(SUMMARY_COMMENT)).toHaveLength(2)
  expect(warn).toHaveBeenCalledWith(
    'Could not update the summary comment',
    expect.objectContaining({runId, error: 'Error: GitHub is down'}),
  )
  expect(named('review run')).toEqual([expect.objectContaining({outcome: 'success'})])
  warn.mockRestore()
})

test('runReview with the shadow passes the run and does not run a shadow step again when it throws', async () => {
  let pullFails = false
  const github = fakeGitHub({
    [PULL]: () => {
      if (pullFails) {
        throw new Error('GitHub is down')
      }
      return openPull
    },
  })
  const {log, named} = recordingLog()
  const runs: string[] = []
  // Runs a step again after it throws, as the Workflow does.
  const step: RunStep = async (name, run) => {
    if (name.startsWith('shadow review ')) {
      pullFails = true
    }
    runs.push(name)
    return retryingStep(name, run)
  }
  const agent = agentAnswering([])

  await runReview(
    runParams({step, request: github.request, log, engine: 'shadow', reviewAgent: agent}),
  )

  expect(runs.filter((name) => name === 'shadow review 1 of 1')).toHaveLength(1)
  expect(agent.ask).not.toHaveBeenCalled()
  expect(github.sent(CHECK_RUN)).toHaveLength(1)
  expect(named('review run')).toEqual([expect.objectContaining({outcome: 'success'})])
  expect(named('shadow review')).toEqual([
    expect.objectContaining({
      outcome: 'incomplete',
      failedStepCount: 1,
      stepError: expect.stringContaining('GitHub is down'),
    }),
  ])
})

// The first attempt runs to its end, but the Workflow counts it as timed out.
const timedOutShadowStep: RunStep = async (name, run) => {
  if (!name.startsWith('shadow review ')) {
    return run({attempt: 1, isLastAttempt: false})
  }
  await run({attempt: 1, isLastAttempt: false})
  return run({attempt: 2, isLastAttempt: false})
}

test('runReview with the shadow does not review again in a step that starts again after a time-out', async () => {
  const {log, named} = recordingLog()
  const agent = agentAnswering([])

  await runReview(runParams({step: timedOutShadowStep, log, engine: 'shadow', reviewAgent: agent}))

  expect(agent.ask).toHaveBeenCalledTimes(REVIEWERS.length)
  expect(named('shadow chunk review')).toHaveLength(REVIEWERS.length)
  expect(named('shadow review')).toEqual([
    expect.objectContaining({
      outcome: 'incomplete',
      failedStepCount: 1,
      stepError: expect.stringContaining('does not run again'),
    }),
  ])
})

test('runReview with the shadow passes the run when a shadow step or the shadow log step fails', async () => {
  const github = fakeGitHub()
  const {log, named} = recordingLog()
  const recording = recordingStep()
  const step: RunStep = async (name, run) => {
    if (name.startsWith('shadow ') || name === 'log shadow review') {
      throw new Error('The step timed out')
    }
    return recording.step(name, run)
  }

  await expect(
    runReview(
      runParams({
        step,
        request: github.request,
        log,
        engine: 'shadow',
        reviewAgent: agentAnswering([]),
      }),
    ),
  ).resolves.toBeUndefined()

  expect(github.sent(CHECK_RUN)).toHaveLength(1)
  expect(github.sent(CHECK_RUN)[0].body).toMatchObject({conclusion: 'success'})
  expect(named('shadow review')).toEqual([])
})

test('runReview with the shadow after a restart that follows a shadow step logs each shadow event one time', async () => {
  const steps = durableSteps()
  const {log, named} = recordingLog()
  const agent = agentAnswering([mediumFinding])
  const params = {log, engine: 'shadow' as const, reviewAgent: agent}

  await runReview(runParams({...params, step: steps.run('shadow review 1 of 1')}))
  await runReview(runParams({...params, step: steps.run()}))

  expect(agent.ask).toHaveBeenCalledTimes(CALLS_WITH_CHECKED_FINDING)
  expect(named('shadow chunk review')).toHaveLength(REVIEWERS.length)
  expect(named('shadow review')).toEqual([expect.objectContaining({outcome: 'done'})])
})

test.each<{name: string; outcome: string; routes: Record<string, Route>}>([
  {
    name: 'the pull request is closed',
    outcome: 'skipped',
    routes: {[PULL]: () => ({state: 'closed', head: {sha: headSha}})},
  },
  {
    name: 'a step after the start fails',
    outcome: 'error',
    routes: {
      [FILES]: () => {
        throw new Error('GitHub is down')
      },
    },
  },
  {
    name: 'the failure report also fails',
    outcome: 'error',
    routes: {
      [FILES]: () => {
        throw new Error('GitHub is down')
      },
      [CHECK_RUN]: () => {
        throw new Error('GitHub is down')
      },
    },
  },
  {
    name: 'the start fails',
    outcome: 'error',
    routes: {
      [CHECK_RUNS]: () => {
        throw new Error('GitHub is down')
      },
    },
  },
])('runReview logs a run event with the $outcome outcome when $name', async ({outcome, routes}) => {
  const {log, named} = recordingLog()

  await runReview(runParams({request: fakeGitHub(routes).request, log})).catch(() => {})

  expect(named('review run')).toEqual([expect.objectContaining({outcome})])
})
