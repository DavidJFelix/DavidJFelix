import {deserialize, serialize} from 'node:v8'
import {expect, test, vi} from 'vitest'
import {type RunCheckRunWorkParams, runCheckRunWork} from './check-run-work'
import {createMemoryReviewRunStore, type ReviewRun, type ReviewRunStatus} from './review-run-store'
import type {RunStep} from './run-review'
import type {CheckRunWorkParams} from './webhook'
import type {LogWideEvent} from './wide-event'

const installation = {installationId: 5, repositoryId: 9, owner: 'DavidJFelix', name: 'DavidJFelix'}
const threadSync: CheckRunWorkParams = {kind: 'thread-sync', ...installation, pullNumber: 769}
const dismissal: CheckRunWorkParams = {
  kind: 'dismiss',
  ...installation,
  checkRunId: 31,
  login: 'DavidJFelix',
  deliveryId: '72d3162e-cc78-11e3-81ab-4c9367dc0958',
}

// A failed first attempt gets one more attempt, the last.
const retryingStep: RunStep = async (_name, run) =>
  run({attempt: 1, isLastAttempt: false}).catch(() => run({attempt: 2, isLastAttempt: true}))

const storedRun = (changes: Partial<ReviewRun>): ReviewRun => ({
  runId: 'run-1',
  pullRequestKey: 'davidjfelix/davidjfelix#769',
  headSha: 'e39a9f6002585daebc8265b3d94e094471f4a3d9',
  checkRunId: 31,
  status: 'failed',
  reportedFindingCount: 1,
  startedAt: new Date('2026-12-12T10:00:00Z'),
  ...changes,
})

// Run 1 owns check run 31, which the work changes. Run 2 owns check run 32.
function setup(status: ReviewRunStatus, changes: Partial<RunCheckRunWorkParams> = {}) {
  const runs = new Map([
    ['run-1', storedRun({status})],
    ['run-2', storedRun({runId: 'run-2', checkRunId: 32, status})],
  ])
  const reviewRunStore = createMemoryReviewRunStore(runs)
  const log = vi.fn<LogWideEvent>()
  const params: RunCheckRunWorkParams = {
    work: threadSync,
    step: retryingStep,
    syncCheckRun: async () => ({result: 'unchanged'}),
    dismissCheckRun: async () => 'unchanged',
    reviewRunStore,
    log,
    ...changes,
  }
  return {params, runs, log, setStatus: vi.spyOn(reviewRunStore, 'setStatusByCheckRunId')}
}

const threadSyncEvent = {
  event: 'check run work',
  kind: 'thread-sync',
  deliveryId: undefined,
  repository: 'DavidJFelix/DavidJFelix',
  pullNumber: 769,
}

test.each<{result: 'resolved' | 'reopened'; before: ReviewRunStatus; after: ReviewRunStatus}>([
  {result: 'resolved', before: 'failed-resolvable', after: 'resolved'},
  {result: 'reopened', before: 'resolved', after: 'failed-resolvable'},
])(
  'runCheckRunWork stores the new status of the check run that a thread sync $result',
  async ({result, before, after}) => {
    const {params, runs, log} = setup(before, {
      syncCheckRun: async () => ({result, checkRunId: 31, status: after}),
    })

    await runCheckRunWork(params)

    expect(runs.get('run-1')).toEqual(storedRun({status: after}))
    expect(runs.get('run-2')).toEqual(storedRun({runId: 'run-2', checkRunId: 32, status: before}))
    expect(log.mock.calls).toEqual([[{...threadSyncEvent, result}]])
  },
)

test('runCheckRunWork stores the dismissed status of the check run', async () => {
  const dismissCheckRun = vi.fn<RunCheckRunWorkParams['dismissCheckRun']>(async () => 'dismissed')
  const {params, runs, log} = setup('failed', {work: dismissal, dismissCheckRun})

  await runCheckRunWork(params)

  expect(dismissCheckRun).toHaveBeenCalledWith(dismissal)
  expect(runs.get('run-1')).toEqual(storedRun({status: 'dismissed'}))
  expect(runs.get('run-2')).toEqual(storedRun({runId: 'run-2', checkRunId: 32}))
  expect(log.mock.calls).toEqual([
    [
      {
        event: 'check run work',
        kind: 'dismiss',
        deliveryId: dismissal.deliveryId,
        repository: 'DavidJFelix/DavidJFelix',
        checkRunId: 31,
        result: 'dismissed',
      },
    ],
  ])
})

test.each([
  {name: 'a thread sync changes nothing', work: threadSync, result: 'unchanged'},
  {name: 'a dismissal is refused', work: dismissal, result: 'refused'},
  {name: 'a dismissal changes nothing', work: dismissal, result: 'unchanged'},
] as const)('runCheckRunWork stores nothing when $name', async ({work, result}) => {
  const {params, log, setStatus} = setup('failed', {work, dismissCheckRun: async () => result})

  await runCheckRunWork(params)

  expect(setStatus).not.toHaveBeenCalled()
  expect(log).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({result}))
})

test.each([
  {name: 'a thread sync', work: threadSync, status: 'resolved'},
  {name: 'a dismissal', work: dismissal, status: 'dismissed'},
] as const)(
  'runCheckRunWork retries a failed store of $name, then only warns',
  async ({work, status}) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const {params, log, setStatus} = setup('failed-resolvable', {
      work,
      syncCheckRun: async () => ({result: 'resolved', checkRunId: 31, status: 'resolved'}),
      dismissCheckRun: async () => 'dismissed',
    })
    setStatus.mockRejectedValue(new Error('D1 is down'))

    await runCheckRunWork(params)

    expect(setStatus).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledExactlyOnceWith('Could not store the review run status', {
      checkRunId: 31,
      status,
      error: 'Error: D1 is down',
    })
    expect(log).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({result: status}))
  },
)

test('runCheckRunWork logs the error and throws again when the GitHub work fails for good', async () => {
  const syncCheckRun = vi.fn<RunCheckRunWorkParams['syncCheckRun']>(async () => {
    throw new Error('GitHub is down')
  })
  const {params, log, setStatus} = setup('failed-resolvable', {syncCheckRun})

  await expect(runCheckRunWork(params)).rejects.toThrow('GitHub is down')

  expect(syncCheckRun).toHaveBeenCalledTimes(2)
  expect(setStatus).not.toHaveBeenCalled()
  expect(log.mock.calls).toEqual([
    [{...threadSyncEvent, result: 'error', error: 'Error: GitHub is down'}],
  ])
})

test('runCheckRunWork does no work again and logs no second event when the instance restarts', async () => {
  // A finished step returns its saved result and does not run again.
  const results = new Map<string, Buffer>()
  const step: RunStep = async (name, run) => {
    const result = results.get(name) ?? serialize(await run({attempt: 1, isLastAttempt: true}))
    results.set(name, result)
    return deserialize(result)
  }
  const syncCheckRun = vi.fn<RunCheckRunWorkParams['syncCheckRun']>(async () => ({
    result: 'resolved',
    checkRunId: 31,
    status: 'resolved',
  }))
  const {params, log, setStatus} = setup('failed-resolvable', {step, syncCheckRun})

  await runCheckRunWork(params)
  await runCheckRunWork(params)

  expect(syncCheckRun).toHaveBeenCalledOnce()
  expect(setStatus).toHaveBeenCalledOnce()
  expect(log).toHaveBeenCalledOnce()
})
