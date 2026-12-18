import type {WorkflowStepConfig} from 'cloudflare:workers'
import {expect, test} from 'vitest'
import type {StepAttempt} from './run-review'
import {createRunStep, type DurableStep, UNTIL_STALE_RETRIES} from './workflow-step'

const config = {retries: {limit: 3, delay: '30 seconds', backoff: 'exponential'}} as const

// Cloudflare calls the step body with attempt 1 first and adds 1 for each retry.
const retryingStep: DurableStep = {
  do: async <Result extends Rpc.Serializable<Result>>(
    _name: string,
    stepConfig: WorkflowStepConfig,
    run: (context: {attempt: number}) => Promise<Result>,
  ) => {
    const tryAttempt = async (attempt: number): Promise<Result> => {
      try {
        return await run({attempt})
      } catch (error) {
        if (attempt > (stepConfig.retries?.limit ?? 0)) {
          throw error
        }
        return tryAttempt(attempt + 1)
      }
    }
    return tryAttempt(1)
  },
}

test.each([
  {failures: 0, expected: [{attempt: 1, isLastAttempt: false}]},
  {
    failures: 3,
    expected: [
      {attempt: 1, isLastAttempt: false},
      {attempt: 2, isLastAttempt: false},
      {attempt: 3, isLastAttempt: false},
      {attempt: 4, isLastAttempt: true},
    ],
  },
])(
  'marks only attempt limit + 1 as last after $failures failures',
  async ({failures, expected}) => {
    const seen: StepAttempt[] = []
    const runStep = createRunStep({step: retryingStep, config})
    const result = await runStep('review 1 of 1', async (attempt) => {
      seen.push(attempt)
      if (seen.length <= failures) {
        throw new Error('outage')
      }
      return 'done'
    })
    expect(result).toBe('done')
    expect(seen).toEqual(expected)
  },
)

test('gives an until-stale step its own retries and keeps the timeout of the config', async () => {
  const configs: WorkflowStepConfig[] = []
  const seen: StepAttempt[] = []
  const recordingStep: DurableStep = {
    do: async (_name, stepConfig, run) => {
      configs.push(stepConfig)
      return run({attempt: UNTIL_STALE_RETRIES.limit + 1})
    },
  }
  const runStep = createRunStep({step: recordingStep, config: {...config, timeout: '1 minute'}})

  await runStep(
    'report failure',
    async (attempt) => {
      seen.push(attempt)
      return null
    },
    {retries: 'until-stale'},
  )

  expect(configs).toEqual([{retries: UNTIL_STALE_RETRIES, timeout: '1 minute'}])
  expect(seen).toEqual([{attempt: UNTIL_STALE_RETRIES.limit + 1, isLastAttempt: true}])
})

test('until-stale retries wait at most an hour apart, and longer than GitHub keeps a check run in progress', () => {
  const waits = Array.from({length: UNTIL_STALE_RETRIES.limit}, (_, index) =>
    UNTIL_STALE_RETRIES.delay({ctx: {attempt: index + 1}}),
  )
  const day = 24 * 60 * 60 * 1000

  expect(waits.slice(0, 3)).toEqual([30_000, 60_000, 120_000])
  expect(Math.max(...waits)).toBe(60 * 60 * 1000)
  expect(waits.reduce((total, wait) => total + wait, 0)).toBeGreaterThan(15 * day)
})
