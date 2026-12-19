import {createPullRequestKey} from '@/diffs/lib/github-pull-requests'
import {type CheckRunOutcome, checkRunLogic} from '../state/check-run-store'
import type {ReviewEngine, ReviewEngineName, ReviewEngineSetting} from './ask-model'
import type {ChunkReviewStore} from './chunk-review-store'
import {bySeverity, decideOutcome, type Finding, isAtLeast, REPORT_SEVERITY} from './findings'
import {
  type GitHubRequest,
  getPullRequest,
  getPullRequestDetails,
  listPullRequestFiles,
} from './github-api'
import type {Chat} from './openrouter'
import {
  createCheckRun,
  findRunCheckRun,
  postReview,
  removeLabel,
  updateCheckRun,
} from './publish-review'
import {readBaseGuides} from './repository-guides'
import {loadRepositorySnapshot} from './repository-snapshot'
import {listResolvedFingerprints} from './resolved-threads'
import {createReviewAgentAsk, type ReviewAgent} from './review-agent'
import {probeReviewAgent} from './review-agent-probe'
import {renderFileList, renderPullRequestDescription} from './review-chunks'
import {
  type CheckRunOutput,
  findingSummary,
  formatCheckRunOutput,
  type NotReviewedFile,
  neutralizeMarkdown,
} from './review-markdown'
import {
  type ChunkReviewOutcome,
  mapWithConcurrency,
  planChunkReviews,
  reviewChunks,
  summarizeChunkReviews,
} from './review-pull-request'
import type {ReviewRunStore} from './review-run-store'
import {REVIEWERS} from './reviewers'
import {OVER_LIMIT_REASON, selectReviewFiles} from './select-review-files'
import {runShadowReview} from './shadow-review'
import {addRunNote, formatRunSection, updateSummaryComment} from './summary-comment'
import type {SummaryCommentLock} from './summary-comment-lock'
import {createToolLoop} from './tool-loop'
import {
  type CheckRunWorkParams,
  createInstance,
  type ReviewRunParams,
  type WorkflowBinding,
} from './webhook'
import {type LogWideEvent, logWideEvent, type WideEventFields, withChatEvents} from './wide-event'

export interface StepAttempt {
  // Counted from 1.
  attempt: number
  isLastAttempt: boolean
}

export interface StepOptions {
  // `until-stale` tries the step again for longer than GitHub keeps a check
  // run in progress (src/reviews/lib/workflow-step.ts).
  retries?: 'default' | 'until-stale'
}

// Runs one durable step. When the Workflow instance restarts, a step that
// finished returns its saved result and does not run again.
export type RunStep = <Result extends Rpc.Serializable<Result>>(
  name: string,
  run: (attempt: StepAttempt) => Promise<Result>,
  options?: StepOptions,
) => Promise<Result>

// Each chunk costs one chunk review for each reviewer, so a review covers at
// most this many chunks.
const MAX_REVIEWED_CHUNKS = 150

// Cloudflare keeps at most 1 MiB for each Workflow step result. The result of 3
// chunk reviews whose answers are at the finding limits is about 0.85 MiB.
const UNITS_PER_STEP = 3
const PARALLEL_STEPS = 6

const SUPERSEDED_OUTPUT: CheckRunOutput = {
  title: 'The pull request changed during the review',
  summary:
    'The pull request was closed or got a new head during the review, so this review posted nothing.',
}

export interface RunReviewParams extends ReviewRunParams {
  // The Workflow instance id, so the events of one run share one value.
  runId: string
  step: RunStep
  // Authenticated as the installation.
  request: GitHubRequest
  chat: Chat
  store: ChunkReviewStore
  summaryCommentLock: SummaryCommentLock
  reviewRunStore: ReviewRunStore
  checkRunWorkflow: WorkflowBinding<CheckRunWorkParams>
  model: string
  // From the REVIEW_ENGINE setting.
  engine: ReviewEngineSetting
  // With the tool loop, the probe asks this agent. With the harness, each
  // chunk review and each check of a finding ask it. With the shadow, the
  // reviews after the posted review ask it.
  reviewAgent?: ReviewAgent
  log?: LogWideEvent
}

export async function runReview({
  installationId,
  repositoryId,
  owner,
  name,
  pullNumber,
  headSha: eventHeadSha,
  label,
  rerun = false,
  runId,
  step,
  request,
  chat,
  store,
  summaryCommentLock,
  reviewRunStore,
  checkRunWorkflow,
  model,
  engine,
  reviewAgent,
  log: unsafeLog = logWideEvent,
}: RunReviewParams): Promise<void> {
  // Logging is best effort: a failed log must not change the review.
  const log: LogWideEvent = (event) => {
    try {
      unsafeLog(event)
    } catch {}
  }
  const repository = {owner, name}
  const runFields = {runId, repository: `${owner}/${name}`, installationId, pullNumber, model}
  const pull = {request, repository, pullNumber}
  const openHeadSha = async () => {
    const state = await getPullRequest(pull)
    return state.open ? state.headSha : undefined
  }
  // A run event is logged in a step, so a restart does not log it again.
  const logRun = (outcome: string, fields: WideEventFields = {}) =>
    step(`log ${outcome} run`, async () => {
      log({event: 'review run', ...runFields, ...fields, outcome})
      return null
    }).catch(() => null)
  const logError = (fields: WideEventFields, error: unknown) =>
    logRun('error', {...fields, error: String(error)})
  // The stored run is only a record. A failed write must not change the review,
  // so the last attempt only warns. The write is in a step, so a restart does
  // not write it again with another time.
  const storeRun = (stepName: string, write: () => Promise<void>) =>
    step(stepName, async ({isLastAttempt}) => {
      await write().catch((error: unknown) => {
        if (!isLastAttempt) {
          throw error
        }
        console.warn('Could not store the review run', {...runFields, error: String(error)})
      })
      return null
    }).catch(() => null)
  const completeCheckRun = (
    checkRunId: number,
    outcome: CheckRunOutcome,
    output: CheckRunOutput,
  ) => {
    const checkRun = checkRunLogic.createStore({status: 'in-progress'})
    checkRun.trigger.completed({outcome, output})
    return updateCheckRun({request, repository, checkRunId, state: checkRun.getSnapshot().context})
  }
  const started = await step('start', async () => {
    if (label !== undefined) {
      // The label only asks for a review. A failed removal does not stop it.
      await removeLabel({...pull, label}).catch((error: unknown) => {
        console.warn('Could not remove the review label', {...runFields, error: String(error)})
      })
    }
    const currentSha = await openHeadSha()
    // A label or a rerun asks for a review of the current head, which can be
    // newer than the head in the event.
    const headSha = label === undefined && !rerun ? eventHeadSha : currentSha
    if (headSha === undefined || headSha !== currentSha) {
      return null
    }
    const checkRun = {request, repository, headSha, runId}
    return {
      headSha,
      checkRunId: (await findRunCheckRun(checkRun)) ?? (await createCheckRun(checkRun)),
    }
  }).catch(async (error: unknown) => {
    await logError({}, error)
    // A start attempt can create the check run and lose the answer.
    await step(
      'report failed start',
      async () => {
        const {headSha} = await getPullRequest(pull)
        const checkRunId = await findRunCheckRun({request, repository, headSha, runId})
        if (checkRunId !== undefined) {
          await completeCheckRun(
            checkRunId,
            'failed',
            failedOutput('The review could not start', error),
          )
        }
        return null
      },
      {retries: 'until-stale'},
    )
    throw error
  })
  if (started === null) {
    await logRun('skipped')
    return
  }
  const {headSha, checkRunId} = started
  const startedFields = {headSha, checkRunId}
  await storeRun('store run start', () =>
    reviewRunStore.start({
      runId,
      pullRequestKey: createPullRequestKey({owner, repo: name, number: pullNumber}),
      headSha,
      checkRunId,
      startedAt: new Date(),
    }),
  )
  // Call it after the check run is complete. Give it the same outcome.
  const finishRun = (status: CheckRunOutcome, reported: readonly Finding[] = []) =>
    storeRun('store run finish', () =>
      reviewRunStore.finish({
        runId,
        status,
        reportedFindingCount: reported.length,
        highestReportedSeverity: reported.toSorted(bySeverity).at(0)?.severity,
        finishedAt: new Date(),
      }),
    )
  const isCurrentHead = async () => (await openHeadSha()) === headSha
  const complete = (outcome: CheckRunOutcome, output: CheckRunOutput) =>
    completeCheckRun(checkRunId, outcome, output)
  const loadSnapshot = memoize(() =>
    loadRepositorySnapshot({request, repository, commitSha: headSha}),
  )
  // The probe runs at the same time as the review, and the review does not use
  // its answer.
  const probe =
    engine === 'tool-loop' &&
    reviewAgent &&
    step('probe review agent', async () => {
      await probeReviewAgent({
        agent: reviewAgent,
        loadSnapshot,
        log,
        sharedFields: {...runFields, ...startedFields},
      })
      return null
    }).catch(() => null)
  try {
    const createEngine = selectReviewEngine({
      engine: engine === 'shadow' ? 'tool-loop' : engine,
      chat,
      reviewAgent,
      log,
    })
    const selection = await step('read pull request and guides', async ({isLastAttempt}) => {
      const [files, details] = await Promise.all([
        listPullRequestFiles(pull),
        getPullRequestDetails(pull),
      ])
      const selected = selectReviewFiles(files)
      const guides = details.baseIsDefaultBranch
        ? await readBaseGuides({
            request,
            repository,
            baseSha: details.baseSha,
            paths: selected.files.map(({path}) => path),
            isLastAttempt,
          })
        : {}
      return {
        ...selected,
        description: renderPullRequestDescription(details),
        fileList: renderFileList(files),
        guides,
      }
    })
    const planned = planChunkReviews({files: selection.files})
    const units = planned.slice(0, MAX_REVIEWED_CHUNKS * REVIEWERS.length)
    const notReviewed = [
      ...selection.notReviewed,
      ...uniquePaths(planned.slice(units.length).map(({chunk}) => chunk.path)).map(
        (path): NotReviewedFile => ({path, reason: OVER_LIMIT_REASON}),
      ),
    ]
    const batches = Array.from({length: Math.ceil(units.length / UNITS_PER_STEP)}, (_, index) =>
      units.slice(index * UNITS_PER_STEP, (index + 1) * UNITS_PER_STEP),
    )
    const chunkReviewContext = {
      model,
      scope: `installation:${installationId}`,
      store,
      description: selection.description,
      fileList: selection.fileList,
      guides: selection.guides,
    }
    const batchOutcomes = await mapWithConcurrency({
      items: batches.map((batch, index) => ({batch, index})),
      limit: PARALLEL_STEPS,
      run: ({batch, index}) =>
        step(`review ${index + 1} of ${batches.length}`, async ({attempt, isLastAttempt}) => {
          if (!(await isCurrentHead())) {
            return null
          }
          const outcomes = await reviewChunks({
            units: batch,
            ...chunkReviewContext,
            engine: createEngine({...runFields, ...startedFields, step: index + 1, attempt}),
            headSnapshot: await loadSnapshot(),
          })
          // The store keeps each answer that parsed, so a new attempt pays again
          // only for the reviews that failed or did not parse.
          const retryable = outcomes.filter((outcome) => outcome.retryable)
          if (retryable.length > 0 && !isLastAttempt) {
            throw new Error(
              `Retrying the step after ${retryable.length} of ${outcomes.length} chunk reviews failed: ${retryable[0].error}`,
            )
          }
          return outcomes.map(withReportedFindingsOnly)
        }),
    })
    const completed = batchOutcomes.filter((outcomes) => outcomes !== null)
    if (completed.length < batches.length) {
      await step('complete check run', () => complete('superseded', SUPERSEDED_OUTPUT))
      await finishRun('superseded')
      await logRun('superseded', startedFields)
      return
    }
    const review = summarizeChunkReviews({units, outcomes: completed.flat()})
    const outcome = decideOutcome(review.findings, {
      failedChunkReviewCount: review.failures.length,
      lineTooLongCount: selection.lineTooLongCount,
    })
    const posted = await step('post findings', async () =>
      (await isCurrentHead()) ? postReview({...pull, headSha, findings: outcome.reported}) : null,
    )
    // Resolved threads can clear a check that failed only on findings in
    // threads. The findings can all be in threads that a maintainer resolved
    // before this run, and a thread can be resolved during the run.
    const resolvable =
      outcome.failed &&
      review.failures.length === 0 &&
      selection.lineTooLongCount === 0 &&
      posted?.inline === true
    const reviewedOutcome: CheckRunOutcome = resolvable
      ? 'failed-resolvable'
      : outcome.failed
        ? 'failed'
        : 'passed'
    // A failed comment must not fail the review, so the last attempt only warns.
    const editSummaryComment = (stepName: string, write: () => Promise<void>) =>
      step(stepName, async ({isLastAttempt}) => {
        await write().catch((error: unknown) => {
          if (!isLastAttempt) {
            throw error
          }
          console.warn('Could not update the summary comment', {...runFields, error: String(error)})
        })
        return null
      })
    await step('complete check run', async () => {
      if (posted === null) {
        return complete('superseded', SUPERSEDED_OUTPUT)
      }
      const output = formatCheckRunOutput({
        outcome,
        review,
        notReviewed,
        lineTooLongCount: selection.lineTooLongCount,
        postedCount: posted.count,
      })
      return complete(reviewedOutcome, output)
    })
    if (posted === null) {
      await finishRun('superseded')
    } else {
      await finishRun(reviewedOutcome, outcome.reported)
      if (resolvable) {
        // A CheckRunWorkflow instance runs the sync, so that it never runs at
        // the same time as a sync of the webhook. If the instance cannot
        // start, the check run stays failed.
        await step('queue sync with threads', async ({isLastAttempt}) => {
          await createInstance({
            workflow: checkRunWorkflow,
            id: `thread-sync-check-run-${checkRunId}`,
            params: {kind: 'thread-sync', installationId, repositoryId, owner, name, pullNumber},
          }).catch((error: unknown) => {
            if (!isLastAttempt) {
              throw error
            }
            console.warn('Could not queue the sync of the check run with the threads', {
              ...runFields,
              error: String(error),
            })
          })
          return null
        })
      }
      await editSummaryComment('update summary comment', async () => {
        const {title} = formatCheckRunOutput({
          outcome,
          review,
          notReviewed,
          lineTooLongCount: selection.lineTooLongCount,
          postedCount: posted.count,
        })
        // The section lists the findings itself, so its details leave them out.
        const {text: details} = formatCheckRunOutput({
          outcome: {...outcome, reported: []},
          review,
          notReviewed,
          lineTooLongCount: selection.lineTooLongCount,
          postedCount: posted.count,
        })
        const findings = outcome.reported.map((finding, index) => ({
          fingerprint: posted.fingerprints[index],
          text: neutralizeMarkdown(findingSummary(finding)),
        }))
        const section = formatRunSection({
          checkRunId,
          headSha,
          costUsd: review.usage.costUsd,
          title,
          findings,
          ...(details === undefined ? {} : {details}),
        })
        await updateSummaryComment({
          ...pull,
          section,
          resolvedFingerprints: await listResolvedFingerprints(pull),
          lock: summaryCommentLock,
        })
      })
    }
    await logRun(posted === null ? 'superseded' : outcome.failed ? 'failure' : 'success', {
      ...startedFields,
      chunkReviewCount: review.chunkReviewCount,
      cachedCount: review.cachedCount,
      failedChunkReviewCount: review.failures.length,
      reportedCount: outcome.reported.length,
      uncheckedCount: outcome.unchecked.length,
      postedCount: posted?.count,
      notReviewedCount: notReviewed.length,
    })
    if (engine === 'shadow' && posted !== null) {
      const note = await runShadowReview({
        step,
        batches,
        postedOutcomes: completed,
        context: chunkReviewContext,
        loadSnapshot,
        ...(reviewAgent === undefined
          ? {}
          : {createHarness: selectReviewEngine({engine: 'harness', chat, reviewAgent, log})}),
        isCurrentHead,
        parallelSteps: PARALLEL_STEPS,
        sharedFields: {...runFields, ...startedFields},
        log,
      })
      if (note !== undefined) {
        // The check run is complete, so a failed step must not reach the
        // failure report.
        await editSummaryComment('add shadow review to summary comment', async () =>
          addRunNote({
            ...pull,
            checkRunId,
            note,
            resolvedFingerprints: await listResolvedFingerprints(pull),
            lock: summaryCommentLock,
          }),
        ).catch(() => null)
      }
    }
  } catch (error) {
    // Logged before the failure report, because the report also fails when
    // GitHub is down.
    await logError(startedFields, error)
    // No other code completes a check run that is in progress, and GitHub
    // shows no Re-run on it. So the report tries again for longer than GitHub
    // keeps the check run in progress.
    await step(
      'report failure',
      () => complete('failed', failedOutput('The review failed', error)),
      {retries: 'until-stale'},
    )
    await finishRun('failed')
    throw error
  } finally {
    await probe
  }
}

interface SelectReviewEngineParams {
  engine: ReviewEngineName
  chat: Chat
  reviewAgent?: ReviewAgent
  log: LogWideEvent
}

function failedOutput(title: string, error: unknown): CheckRunOutput {
  return {title, summary: neutralizeMarkdown(String(error).slice(0, 1000))}
}

// Throws when the setting asks for the harness and the Worker has no binding
// to it. The review then fails and tells why, and does not use the tool loop.
function selectReviewEngine({
  engine,
  chat,
  reviewAgent,
  log,
}: SelectReviewEngineParams): (sharedFields: WideEventFields) => ReviewEngine {
  if (engine === 'tool-loop') {
    return (sharedFields) => ({
      name: engine,
      askModel: createToolLoop({chat: withChatEvents({chat, log, sharedFields})}),
    })
  }
  if (reviewAgent === undefined) {
    throw new Error(
      'REVIEW_ENGINE is harness, but the Worker has no REVIEW_AGENT binding, so the review cannot run.',
    )
  }
  return (sharedFields) => ({
    name: engine,
    askModel: createReviewAgentAsk({agent: reviewAgent, log, sharedFields}),
  })
}

function uniquePaths(paths: readonly string[]): string[] {
  return [...new Set(paths)]
}

// Findings under the report severity are never posted. Dropping them keeps the
// step result small.
function withReportedFindingsOnly(outcome: ChunkReviewOutcome): ChunkReviewOutcome {
  return {
    ...outcome,
    findings: outcome.findings.filter(({severity}) =>
      isAtLeast({severity, threshold: REPORT_SEVERITY}),
    ),
  }
}

// Shares one load between calls, and loads again after a failure.
function memoize<Value>(load: () => Promise<Value>): () => Promise<Value> {
  let loaded: Promise<Value> | undefined
  return () => {
    loaded ??= load().catch((error: unknown) => {
      loaded = undefined
      throw error
    })
    return loaded
  }
}
