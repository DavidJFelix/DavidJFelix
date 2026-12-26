import * as z from 'zod'
import {
  isRetryable,
  type ReviewEngine,
  readWrappedAnswer,
  withSubmitCallTextUnwrapped,
} from './ask-model'
import {type ChunkReviewStore, chunkReviewKey} from './chunk-review-store'
import {
  anchorFindings,
  FINDINGS_ANSWER_SHAPE,
  type Finding,
  type ModelFinding,
  modelAnswerSchema,
  type PlacedFinding,
  placeFindings,
  reviewerFindingSchema,
} from './findings'
import {
  addUsage,
  type CompletionUsage,
  extractJson,
  findJsonSyntaxError,
  hasJsonObjectStart,
  matchTopLevelJson,
  NO_USAGE,
} from './openrouter'
import {selectGuides} from './repository-guides'
import {type RepositorySnapshot, readsStillMatch} from './repository-snapshot'
import {
  type ChunkPullRequestFilesOptions,
  chunkPullRequestFiles,
  type PullRequestFile,
  type ReviewChunk,
  renderChunk,
  renderFileList,
} from './review-chunks'
import {createReviewTools} from './review-tools'
import {buildSystemPrompt, REVIEWERS, type Reviewer} from './reviewers'
import {verifyFindings} from './verify-findings'
import {type LogWideEvent, logWideEvent, type WideEventFields} from './wide-event'

export interface ChunkReviewContext {
  model: string
  scope: string
  store: ChunkReviewStore
  engine: ReviewEngine
  // From renderPullRequestDescription.
  description: string
  fileList: string
  // From readBaseGuides. Each chunk gets the guides that apply to its file.
  guides?: Readonly<Record<string, string>>
  // With it, reviewers get tools that read files outside the chunk.
  headSnapshot?: RepositorySnapshot
  log?: LogWideEvent
}

export interface ChunkReviewUnit {
  chunk: ReviewChunk
  // The position of the chunk in the plan, counted from 0.
  chunkIndex: number
  reviewer: Reviewer
}

export interface ReviewChunkParams extends ChunkReviewContext, ChunkReviewUnit {}

export interface ChunkReviewOutcome {
  findings: Finding[]
  cached: boolean
  usage: CompletionUsage
  error?: string
  // True when a call failed and a new attempt can succeed, for example after a
  // network error. An answer that did not parse is not retryable.
  retryable?: boolean
  // Step results saved before this field do not have it.
  durationMs?: number
}

export async function reviewChunk({
  chunk,
  chunkIndex,
  reviewer,
  model,
  scope,
  store,
  engine,
  description,
  fileList,
  guides = {},
  headSnapshot,
  log = logWideEvent,
}: ReviewChunkParams): Promise<ChunkReviewOutcome> {
  const rendered = renderChunk(chunk)
  const prompt = `${description}\n\n${fileList}\n\n${rendered.text}`
  const tools = headSnapshot === undefined ? undefined : createReviewTools(headSnapshot)
  const system = buildSystemPrompt({
    reviewer,
    withTools: tools !== undefined,
    guides: selectGuides({guides, path: chunk.path}),
  })
  const key = await chunkReviewKey({
    // A review saved by one engine never answers for another. The keys of the
    // tool loop are older than the engines, so they stay without the engine name.
    scope: engine.name === 'tool-loop' ? scope : `${scope}:${engine.name}`,
    model,
    reviewerId: reviewer.id,
    systemPrompt: system,
    prompt,
  })
  const anchor = (findings: readonly ModelFinding[]) =>
    anchorFindings({reviewerId: reviewer.id, chunk, rendered, findings})
  // The store only saves cost. When it fails, the chunk is reviewed anyway and
  // the failure does not fail the review.
  const saved = await store.get(key).catch(warnStoreFailure)
  if (saved && readsStillMatch(saved.reads, headSnapshot)) {
    return {findings: anchor(saved.findings), cached: true, usage: NO_USAGE}
  }
  const eventFields = {
    reviewer: reviewer.id,
    path: chunk.path,
    chunk: chunkIndex + 1,
    chunkLines: chunk.hunks.reduce((total, hunk) => total + hunk.lines.length, 0),
  }
  // The review and the checks of its findings ask through it, for each engine.
  const askModel = withSubmitCallTextUnwrapped(engine.askModel)
  const result = await askModel({
    model,
    system,
    prompt,
    tools,
    answerShape: FINDINGS_ANSWER_SHAPE,
    eventFields,
  })
  // reviewChunk saves only an answer that fully parses and whose checks did not
  // fail, so the next run asks again after a failure. It still returns the usage
  // of each model call before the failure, because the provider bills those calls.
  if ('error' in result) {
    return {
      findings: [],
      cached: false,
      usage: result.usage,
      error: String(result.error),
      retryable: isRetryable(result.error),
    }
  }
  const unwrapped = unwrapChunkAnswer(result.text)
  if (unwrapped.wrapperKey !== undefined) {
    log({
      event: 'answer unwrapped',
      ...eventFields,
      engine: engine.name,
      answerWrapperKey: unwrapped.wrapperKey,
    })
  }
  const answer = parseModelAnswer(unwrapped.text)
  const placed = placeFindings({chunk, rendered, findings: answer.findings})
  for (const [index, place] of placed.entries()) {
    if (place.outcome !== 'kept') {
      log({
        event: 'finding outside chunk',
        ...eventFields,
        engine: engine.name,
        finding: index + 1,
        chunkLabels: rendered.newLineByLabel.size,
        ...placeFields(place),
      })
    }
  }
  // A finding that is not in the chunk cannot post, so it is not checked. The
  // valid findings of an answer with a malformed one are checked too.
  const verified = await verifyFindings({
    findings: placed.flatMap((place) => (place.outcome === 'dropped' ? [] : [place.finding])),
    prompt,
    chunkPath: chunk.path,
    askModel,
    model,
    tools,
    eventFields,
    log: (event) => log({...event, engine: engine.name}),
  })
  const usage = addUsage(result.usage, verified.usage)
  const error = answer.error ?? verified.error
  if (error !== undefined) {
    return {
      findings: anchor(verified.findings),
      cached: false,
      usage,
      error,
      ...(answer.error === undefined ? {retryable: verified.retryable} : {}),
    }
  }
  const reads = [...result.reads, ...verified.reads]
  await store.put(key, {findings: verified.findings, usage, reads}).catch(warnStoreFailure)
  return {findings: anchor(verified.findings), cached: false, usage}
}

function placeFields(place: Exclude<PlacedFinding, {outcome: 'kept'}>): WideEventFields {
  const given = place.outcome === 'repaired' ? place.given : place.finding
  return {
    outcome: place.outcome,
    findingPath: given.path ?? undefined,
    label: given.label,
    endLabel: given.endLabel ?? undefined,
    ...(place.outcome === 'dropped'
      ? {reason: place.reason}
      : {
          repairedLabel: place.finding.label,
          repairedEndLabel: place.finding.endLabel ?? undefined,
        }),
  }
}

const STORE_FAILURE_LOG_MESSAGE = 'Chunk review store failed; the review continues without it'

function warnStoreFailure(error: unknown): undefined {
  console.warn(STORE_FAILURE_LOG_MESSAGE, {error: String(error)})
  return undefined
}

interface ParsedModelAnswer {
  findings: ModelFinding[]
  error?: string
}

const CHUNK_ANSWER_KEYS: ReadonlySet<string> = new Set([
  'findings',
  'finding',
  'answer',
  ...Object.keys(reviewerFindingSchema.shape),
])

interface ChunkAnswerText {
  text: string
  wrapperKey?: string
}

function unwrapChunkAnswer(text: string): ChunkAnswerText {
  if (readFindingItems(text) !== undefined) {
    return {text}
  }
  const wrapped = readWrappedAnswer({text, answerKeys: CHUNK_ANSWER_KEYS})
  return wrapped !== undefined && readFindingItems(wrapped.text) !== undefined
    ? {text: wrapped.text, wrapperKey: wrapped.key}
    : {text}
}

function parseModelAnswer(text: string): ParsedModelAnswer {
  const items = readFindingItems(text)
  if (items === undefined) {
    return {findings: [], error: describeUnreadableAnswer(text)}
  }
  const findings = items.flatMap((item) => {
    const parsed = reviewerFindingSchema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
  const malformedCount = items.length - findings.length
  return malformedCount > 0
    ? {findings, error: `Malformed findings in the answer: ${malformedCount}`}
    : {findings}
}

// A model can answer with a JSON array and no object around it. That array, or
// the first Markdown fence that holds only that array, is the findings list. A
// model can also answer with one finding and no list around
// it. That finding counts as a list of one. Two or more findings with no list do
// not count, because the text can quote finding-shaped JSON. An answer that the
// token limit cut can hold a complete finding before the cut, so a cut answer
// does not count.
function readFindingItems(text: string): unknown[] | undefined {
  const answer = tryExtractJson(text, modelAnswerSchema)
  if (answer !== undefined) {
    return answer.findings
  }
  if (findJsonSyntaxError(text) !== undefined) {
    return undefined
  }
  const list = tryParseJsonArray(text) ?? tryParseJsonArray(firstFenceContent(text))
  if (list !== undefined) {
    return list
  }
  if (matchTopLevelJson(text, reviewerFindingSchema).length > 1) {
    return undefined
  }
  const finding = tryExtractJson(text, reviewerFindingSchema)
  return finding === undefined ? undefined : [finding]
}

const MARKDOWN_FENCE = /```[a-z]*\n([\s\S]*?)```/i

function firstFenceContent(text: string): string {
  return MARKDOWN_FENCE.exec(text)?.[1] ?? ''
}

function tryParseJsonArray(text: string): unknown[] | undefined {
  try {
    const value: unknown = JSON.parse(text)
    return Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}

function tryExtractJson<Value>(text: string, schema: z.ZodType<Value>): Value | undefined {
  try {
    return extractJson(text, schema)
  } catch {
    return undefined
  }
}

// Keys of a tool call or a chat message that a model wrote as text instead of
// its answer.
const TOOL_CALL_KEYS = new Set(['name', 'arguments', 'path', 'query', 'role', 'tool'])

const toolCallTextSchema = z
  .looseObject({})
  .refine((object) => Object.keys(object).some((key) => TOOL_CALL_KEYS.has(key)), {
    error: 'The object has no key of a tool call or a chat message',
  })

const emptyObjectSchema = z.strictObject({})

const findingsTextSchema = z.union([
  z.object({findings: z.string()}),
  z.object({finding: z.string()}),
])

function describeMissingFindingsList(text: string): string {
  const looseFindingCount = matchTopLevelJson(text, reviewerFindingSchema).length
  if (looseFindingCount > 1) {
    return `No findings list: ${looseFindingCount} findings without a list around them`
  }
  if (tryExtractJson(text, findingsTextSchema) !== undefined) {
    return 'No findings list: the findings are a string that is not a JSON array'
  }
  if (tryExtractJson(text, toolCallTextSchema) !== undefined) {
    return 'No findings list: the answer is a tool call or a message written as text'
  }
  return tryExtractJson(text, emptyObjectSchema) === undefined
    ? 'No findings list'
    : 'No findings list: the answer is an empty object'
}

// The check run shows the first `MAX_FAILURE_CHARS` characters of each failure, so
// the start and the end of the answer get 40 characters each. The two ends show
// the shape of the answer and whether it is cut off.
const ANSWER_END_CHARS = 40

function describeUnreadableAnswer(text: string): string {
  const reason = hasJsonObjectStart(text)
    ? (findJsonSyntaxError(text) ?? describeMissingFindingsList(text))
    : 'No JSON object'
  const excerpt =
    text.length <= 2 * ANSWER_END_CHARS
      ? `: ${JSON.stringify(text)}`
      : `. It starts with ${JSON.stringify(text.slice(0, ANSWER_END_CHARS))} and ends with ${JSON.stringify(text.slice(-ANSWER_END_CHARS))}`
  return `${reason}. The answer has ${text.length} characters${excerpt}.`
}

export interface PlanChunkReviewsParams extends ChunkPullRequestFilesOptions {
  files: readonly PullRequestFile[]
  reviewers?: readonly Reviewer[]
}

export function planChunkReviews({
  files,
  reviewers = REVIEWERS,
  ...chunkOptions
}: PlanChunkReviewsParams): ChunkReviewUnit[] {
  return chunkPullRequestFiles(files, chunkOptions).flatMap((chunk, chunkIndex) =>
    reviewers.map((reviewer) => ({chunk, chunkIndex, reviewer})),
  )
}

export interface ReviewChunksParams extends ChunkReviewContext {
  units: readonly ChunkReviewUnit[]
  concurrency?: number
}

// Returns one outcome per unit, in order. A unit that throws becomes an outcome
// with an error, so one failed chunk does not stop the others.
export async function reviewChunks({
  units,
  concurrency = 8,
  ...context
}: ReviewChunksParams): Promise<ChunkReviewOutcome[]> {
  return mapWithConcurrency({
    items: units,
    limit: concurrency,
    run: async (unit) => {
      // On a deployed Worker the clock moves only at I/O, so this measures the
      // wait for the model and the store.
      const startedAt = Date.now()
      const outcome = await reviewChunk({...unit, ...context}).catch(
        (error: unknown): ChunkReviewOutcome => ({
          findings: [],
          cached: false,
          usage: NO_USAGE,
          error: String(error),
          retryable: isRetryable(error),
        }),
      )
      return {...outcome, durationMs: Date.now() - startedAt}
    },
  })
}

export interface FailedChunkReview {
  path: string
  reviewerId: string
  error: string
}

export interface ChunkReviewCost {
  path: string
  // Set only when the file has more than one chunk. Counts from 1.
  part?: number
  reviewerId: string
  cached: boolean
  usage: CompletionUsage
}

export interface PullRequestReview {
  findings: Finding[]
  failures: FailedChunkReview[]
  chunkReviewCount: number
  cachedCount: number
  usage: CompletionUsage
  // One entry per chunk review, in the order of the units.
  costs: ChunkReviewCost[]
}

export interface SummarizeChunkReviewsParams {
  units: readonly ChunkReviewUnit[]
  // One outcome per unit, in the same order.
  outcomes: readonly ChunkReviewOutcome[]
}

export function summarizeChunkReviews({
  units,
  outcomes,
}: SummarizeChunkReviewsParams): PullRequestReview {
  if (outcomes.length !== units.length) {
    throw new Error(`Expected ${units.length} chunk review outcomes, got ${outcomes.length}`)
  }
  return {
    findings: outcomes.flatMap((outcome) => outcome.findings),
    failures: outcomes.flatMap(({error}, index) =>
      error === undefined
        ? []
        : [{path: units[index].chunk.path, reviewerId: units[index].reviewer.id, error}],
    ),
    chunkReviewCount: units.length,
    cachedCount: outcomes.filter((outcome) => outcome.cached).length,
    usage: outcomes.map((outcome) => outcome.usage).reduce(addUsage, NO_USAGE),
    costs: chunkReviewCosts({units, outcomes}),
  }
}

function chunkReviewCosts({units, outcomes}: SummarizeChunkReviewsParams): ChunkReviewCost[] {
  const chunks = [...new Set(units.map(({chunk}) => chunk))]
  return units.map(({chunk, reviewer}, index) => {
    const fileChunks = chunks.filter(({path}) => path === chunk.path)
    return {
      path: chunk.path,
      ...(fileChunks.length > 1 ? {part: fileChunks.indexOf(chunk) + 1} : {}),
      reviewerId: reviewer.id,
      cached: outcomes[index].cached,
      usage: outcomes[index].usage,
    }
  })
}

export interface ReviewPullRequestParams
  extends Omit<ChunkReviewContext, 'fileList'>, PlanChunkReviewsParams {
  concurrency?: number
}

// A failed chunk review goes into `failures`, and `reviewChunk` does not save
// it, so the next run tries it again.
export async function reviewPullRequest({
  files,
  reviewers,
  maxLinesPerChunk,
  maxPatchLinesPerFile,
  ...context
}: ReviewPullRequestParams): Promise<PullRequestReview> {
  const units = planChunkReviews({files, reviewers, maxLinesPerChunk, maxPatchLinesPerFile})
  const outcomes = await reviewChunks({units, fileList: renderFileList(files), ...context})
  return summarizeChunkReviews({units, outcomes})
}

interface MapWithConcurrencyParams<Item, Result> {
  items: readonly Item[]
  limit: number
  run: (item: Item) => Promise<Result>
}

export async function mapWithConcurrency<Item, Result>({
  items,
  limit,
  run,
}: MapWithConcurrencyParams<Item, Result>): Promise<Result[]> {
  const results: Result[] = Array.from({length: items.length})
  let nextIndex = 0
  // The map rejects when one item fails, so the workers then start no more
  // items. Each item can cost model calls.
  let failed = false
  const worker = async (): Promise<void> => {
    if (failed || nextIndex >= items.length) {
      return
    }
    const index = nextIndex
    nextIndex += 1
    results[index] = await run(items[index]).catch((error: unknown) => {
      failed = true
      throw error
    })
    return worker()
  }
  await Promise.all(Array.from({length: Math.min(Math.max(1, limit), items.length)}, worker))
  return results
}
