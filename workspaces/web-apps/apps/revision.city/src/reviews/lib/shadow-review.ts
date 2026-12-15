import type {ReviewEngine} from './ask-model'
import {type Finding, isAtLeast, REPORT_SEVERITY} from './findings'
import type {RepositorySnapshot} from './repository-snapshot'
import {
  type ChunkReviewContext,
  type ChunkReviewOutcome,
  type ChunkReviewUnit,
  mapWithConcurrency,
  reviewChunks,
} from './review-pull-request'
import type {RunStep} from './run-review'
import type {LogWideEvent, WideEventFields} from './wide-event'

// The events keep only the start of an error and of a finding title.
const ERROR_CHARS = 200
const TITLE_CHARS = 120

const NOT_RUN_AGAIN =
  'The step started again after a time-out or a restart. A shadow step does not run again.'

const NO_AGENT = 'The Worker has no REVIEW_AGENT binding.'

const SHADOW_NOTE = 'Shadow review through the harness, not posted'

type EngineLabel = 'toolLoop' | 'harness'

interface EngineTotals {
  asked: number
  saved: number
  failed: number
  costUsd: number
  durationMs: number
  // The comment line (`path:endLine`) of each finding that the review reports.
  // The review reports one finding for each line.
  reportedLines: string[]
}

type ShadowStepResult =
  | {status: 'reviewed'; toolLoop: EngineTotals; harness: EngineTotals}
  | {status: 'superseded'}
  | {status: 'failed'; error: string}

export interface RunShadowReviewParams {
  step: RunStep
  batches: readonly (readonly ChunkReviewUnit[])[]
  // The outcomes of the posted review, in the same order as `batches`.
  postedOutcomes: readonly (readonly ChunkReviewOutcome[])[]
  context: Omit<ChunkReviewContext, 'engine' | 'headSnapshot'>
  loadSnapshot: () => Promise<RepositorySnapshot | undefined>
  // Undefined when the Worker has no binding to the review agent.
  createHarness?: (sharedFields: WideEventFields) => ReviewEngine
  isCurrentHead: () => Promise<boolean>
  parallelSteps: number
  sharedFields: WideEventFields
  log: LogWideEvent
}

// Reviews the chunks again through the harness after the tool loop posted its
// review, and logs the result. It returns a note for the summary comment, or
// undefined when the Worker has no binding to the review agent. A shadow step
// returns a result also when it fails, so the Workflow does not run it again.
// A new attempt would pay again for a result that nobody posts, so a step that
// starts again returns at once. This function does not throw.
export async function runShadowReview({
  step,
  batches,
  postedOutcomes,
  context,
  loadSnapshot,
  createHarness,
  isCurrentHead,
  parallelSteps,
  sharedFields,
  log,
}: RunShadowReviewParams): Promise<string | undefined> {
  const results =
    createHarness === undefined
      ? []
      : await mapWithConcurrency({
          items: batches.map((units, index) => ({units, index})),
          limit: parallelSteps,
          run: ({units, index}) =>
            step(
              `shadow review ${index + 1} of ${batches.length}`,
              async ({attempt}): Promise<ShadowStepResult> => {
                if (attempt > 1) {
                  return {status: 'failed', error: NOT_RUN_AGAIN}
                }
                try {
                  if (!(await isCurrentHead())) {
                    return {status: 'superseded'}
                  }
                  const outcomes = await reviewChunks({
                    units,
                    ...context,
                    engine: createHarness({
                      ...sharedFields,
                      shadow: true,
                      step: index + 1,
                      attempt,
                    }),
                    headSnapshot: await loadSnapshot(),
                  })
                  const posted = postedOutcomes[index]
                  units.forEach((unit, unitIndex) => {
                    log({
                      event: 'shadow chunk review',
                      ...sharedFields,
                      reviewer: unit.reviewer.id,
                      path: unit.chunk.path,
                      chunk: unit.chunkIndex + 1,
                      ...outcomeFields('toolLoop', posted[unitIndex]),
                      ...outcomeFields('harness', outcomes[unitIndex]),
                    })
                  })
                  return {
                    status: 'reviewed',
                    toolLoop: engineTotals(posted),
                    harness: engineTotals(outcomes),
                  }
                } catch (error) {
                  return {status: 'failed', error: String(error).slice(0, ERROR_CHARS)}
                }
              },
            ).catch((error: unknown) => ({
              status: 'failed' as const,
              error: String(error).slice(0, ERROR_CHARS),
            })),
        })
  await step('log shadow review', async () => {
    log({
      event: 'shadow review',
      ...sharedFields,
      ...runFields({results, stepCount: batches.length, hasHarness: createHarness !== undefined}),
      chunkReviewCount: batches.flat().length,
    })
    return null
  }).catch(() => null)
  return createHarness === undefined
    ? undefined
    : formatShadowNote({results, chunkReviewCount: batches.flat().length})
}

interface FormatShadowNoteParams {
  results: readonly ShadowStepResult[]
  chunkReviewCount: number
}

// The summary comment shows the cost of the posted review in the title of the
// run. The note gives the cost of the harness. When the shadow did not review
// all chunks, the note also gives the cost of the tool loop for the same
// chunks.
function formatShadowNote({results, chunkReviewCount}: FormatShadowNoteParams): string {
  const reviewed = results.flatMap((result) => (result.status === 'reviewed' ? [result] : []))
  const total = (label: EngineLabel, value: (totals: EngineTotals) => number) =>
    reviewed.reduce((sum, result) => sum + value(result[label]), 0)
  const cost = (label: EngineLabel) => total(label, ({costUsd}) => costUsd).toFixed(4)
  const covered = total('harness', ({asked, saved}) => asked + saved)
  if (covered === 0) {
    return `${SHADOW_NOTE}: no result.`
  }
  const findings = new Set(reviewed.flatMap(({harness}) => harness.reportedLines)).size
  const failed = total('harness', (totals) => totals.failed)
  const result = `${plural(findings, 'finding')}, ${plural(failed, 'failed chunk review')}, cost $${cost('harness')}`
  return covered === chunkReviewCount
    ? `${SHADOW_NOTE}: ${result}.`
    : `${SHADOW_NOTE}, ${covered} of ${chunkReviewCount} chunk reviews: ${result}. The tool loop cost $${cost('toolLoop')} for the same chunk reviews.`
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

// Only the findings at or above the report severity are in the step results of
// the posted review, so both engines count only those.
function reportable(findings: readonly Finding[]): Finding[] {
  return findings.filter(({severity}) => isAtLeast({severity, threshold: REPORT_SEVERITY}))
}

function outcomeFields(label: EngineLabel, outcome: ChunkReviewOutcome): WideEventFields {
  const findings = reportable(outcome.findings)
  const count = (keep: (finding: Finding) => boolean) => findings.filter(keep).length
  return {
    [`${label}Failed`]: outcome.error !== undefined,
    [`${label}Error`]: outcome.error?.slice(0, ERROR_CHARS),
    [`${label}Saved`]: outcome.cached,
    [`${label}Critical`]: count(({severity}) => severity === 'critical'),
    [`${label}High`]: count(({severity}) => severity === 'high'),
    [`${label}Medium`]: count(({severity}) => severity === 'medium'),
    [`${label}Checked`]: count(({checked}) => checked),
    [`${label}Unchecked`]: count(({checked}) => !checked),
    [`${label}CostUsd`]: outcome.usage.costUsd,
    [`${label}DurationMs`]: outcome.durationMs,
    // A query matches the findings of the two engines by path and end line.
    [`${label}Findings`]: JSON.stringify(
      findings.map(({severity, path, endLine, checked, title}) => ({
        severity,
        path,
        endLine,
        checked,
        title: title.slice(0, TITLE_CHARS),
      })),
    ),
  }
}

// The review reports the checked findings, one for each comment line. The
// post can leave out some of them, such as a finding with a comment from an
// earlier run.
function reportedLines(outcomes: readonly ChunkReviewOutcome[]): string[] {
  const lines = outcomes.flatMap(({findings}) =>
    reportable(findings)
      .filter(({checked}) => checked)
      .map(({path, endLine}) => `${path}:${endLine}`),
  )
  return [...new Set(lines)]
}

function engineTotals(outcomes: readonly ChunkReviewOutcome[]): EngineTotals {
  const count = (keep: (outcome: ChunkReviewOutcome) => boolean) => outcomes.filter(keep).length
  return {
    asked: count(({cached}) => !cached),
    saved: count(({cached}) => cached),
    failed: count(({error}) => error !== undefined),
    costUsd: outcomes.reduce((total, {usage}) => total + usage.costUsd, 0),
    durationMs: outcomes.reduce((total, {durationMs = 0}) => total + durationMs, 0),
    reportedLines: reportedLines(outcomes),
  }
}

interface RunFieldsParams {
  results: readonly ShadowStepResult[]
  stepCount: number
  hasHarness: boolean
}

// For both engines, the totals count only the chunk reviews of the steps that
// the shadow reviewed. Then the totals of the two engines are for the same
// chunks.
function runFields({results, stepCount, hasHarness}: RunFieldsParams): WideEventFields {
  const reviewed = results.flatMap((result) => (result.status === 'reviewed' ? [result] : []))
  const failed = results.flatMap((result) => (result.status === 'failed' ? [result] : []))
  const toolLoop = reviewed.map((result) => result.toolLoop)
  const harness = reviewed.map((result) => result.harness)
  const toolLoopLines = new Set(toolLoop.flatMap((totals) => totals.reportedLines))
  const harnessLines = new Set(harness.flatMap((totals) => totals.reportedLines))
  return {
    outcome: !hasHarness
      ? 'skipped'
      : results.some(({status}) => status === 'superseded')
        ? 'superseded'
        : failed.length > 0
          ? 'incomplete'
          : 'done',
    reason: hasHarness ? undefined : NO_AGENT,
    stepCount,
    reviewedStepCount: reviewed.length,
    failedStepCount: failed.length,
    stepError: failed.at(0)?.error,
    ...totalFields('toolLoop', toolLoop),
    ...totalFields('harness', harness),
    bothReportedCount: [...harnessLines].filter((line) => toolLoopLines.has(line)).length,
  }
}

function totalFields(label: EngineLabel, totals: readonly EngineTotals[]): WideEventFields {
  const sum = (value: (engine: EngineTotals) => number) =>
    totals.reduce((total, engine) => total + value(engine), 0)
  return {
    [`${label}Asked`]: sum(({asked}) => asked),
    [`${label}Saved`]: sum(({saved}) => saved),
    [`${label}Failed`]: sum(({failed}) => failed),
    [`${label}ReportedCount`]: new Set(totals.flatMap((engine) => engine.reportedLines)).size,
    [`${label}CostUsd`]: sum(({costUsd}) => costUsd),
    [`${label}DurationMs`]: sum(({durationMs}) => durationMs),
  }
}
