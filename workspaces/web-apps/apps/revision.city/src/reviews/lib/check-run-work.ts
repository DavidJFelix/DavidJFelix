import type {DismissResult} from './dismiss-check-run'
import type {SyncResult} from './resolved-threads'
import type {ReviewRunStore, SetReviewRunStatusParams} from './review-run-store'
import type {RunStep} from './run-review'
import type {CheckRunWorkParams, DismissParams, ThreadSyncParams} from './webhook'
import {type LogWideEvent, logWideEvent, type WideEventFields} from './wide-event'

export interface RunCheckRunWorkParams {
  work: CheckRunWorkParams
  step: RunStep
  syncCheckRun: (params: ThreadSyncParams) => Promise<SyncResult>
  dismissCheckRun: (params: DismissParams) => Promise<DismissResult>
  reviewRunStore: ReviewRunStore
  log?: LogWideEvent
}

// Logs one event for each instance, also for an instance that fails.
export async function runCheckRunWork(params: RunCheckRunWorkParams): Promise<void> {
  const {work, step, log = logWideEvent} = params
  const workFields = {
    event: 'check run work',
    kind: work.kind,
    deliveryId: work.deliveryId,
    repository: `${work.owner}/${work.name}`,
    ...(work.kind === 'thread-sync'
      ? {pullNumber: work.pullNumber}
      : {checkRunId: work.checkRunId}),
  }
  // A step logs the event, so a restart does not log it again.
  const logWork = (fields: WideEventFields) =>
    step('log work', async () => {
      log({...workFields, ...fields})
      return null
    })
  const result = await doWork(params).catch(async (error: unknown) => {
    await logWork({result: 'error', error: String(error)})
    throw error
  })
  await logWork({result})
}

// Both GitHub functions read the current check run before they write, so a
// retry or a late instance does not undo a newer change.
async function doWork({
  work,
  step,
  syncCheckRun,
  dismissCheckRun,
  reviewRunStore,
}: RunCheckRunWorkParams): Promise<string> {
  // The stored run is only a record, so the last attempt only warns.
  const storeRunStatus = (status: SetReviewRunStatusParams) =>
    step('store run status', async ({isLastAttempt}) => {
      await reviewRunStore.setStatusByCheckRunId(status).catch((error: unknown) => {
        if (!isLastAttempt) {
          throw error
        }
        console.warn('Could not store the review run status', {...status, error: String(error)})
      })
      return null
    })
  if (work.kind === 'thread-sync') {
    // A sync that stops during a GitHub outage can leave a passing check run
    // with an open thread. Then the pull request can merge with an open finding.
    const synced = await step('sync check run with threads', () => syncCheckRun(work), {
      retries: 'until-stale',
    })
    if (synced.result !== 'unchanged') {
      await storeRunStatus({checkRunId: synced.checkRunId, status: synced.status})
    }
    return synced.result
  }
  const dismissal = await step('dismiss check run', () => dismissCheckRun(work))
  if (dismissal === 'dismissed') {
    await storeRunStatus({checkRunId: work.checkRunId, status: 'dismissed'})
  }
  return dismissal
}
