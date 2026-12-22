import type {WorkflowStepConfig} from 'cloudflare:workers'
import type {RunStep} from './run-review'

// The part of the Workflow step that createRunStep calls. WorkflowStep satisfies it.
export interface DurableStep {
  do: <Result extends Rpc.Serializable<Result>>(
    name: string,
    config: WorkflowStepConfig,
    run: (context: {attempt: number}) => Promise<Result>,
  ) => Promise<Result>
}

export interface CreateRunStepParams {
  step: DurableStep
  config: WorkflowStepConfig & {retries: {limit: number}}
}

const SECOND_MS = 1000
const HOUR_MS = 60 * 60 * SECOND_MS

// At most an hour, so that the step runs soon after an outage ends.
export const untilStaleDelayMs = (failedAttempt: number) =>
  Math.min(30 * SECOND_MS * 2 ** (failedAttempt - 1), HOUR_MS)

// GitHub marks a check run stale when it stays in progress for 14 days
// (https://developer.github.com/changes/2020-02-03-stale-conclusion). These
// retries go on for 15 days.
export const UNTIL_STALE_RETRIES = {
  limit: 366,
  delay: ({ctx}: {ctx: {attempt: number}}) => untilStaleDelayMs(ctx.attempt),
} satisfies WorkflowStepConfig['retries']

export const createRunStep =
  ({step, config}: CreateRunStepParams): RunStep =>
  (name, run, {retries = 'default'} = {}) => {
    const stepConfig =
      retries === 'until-stale' ? {...config, retries: UNTIL_STALE_RETRIES} : config
    return step.do(name, stepConfig, ({attempt}) =>
      // The first attempt is not a retry, so the last attempt is limit + 1.
      run({attempt, isLastAttempt: attempt > stepConfig.retries.limit}),
    )
  }
