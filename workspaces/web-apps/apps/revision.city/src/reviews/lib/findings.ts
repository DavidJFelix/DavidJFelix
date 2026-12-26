import * as z from 'zod'
import type {AnswerShape} from './ask-model'
import {findQuoteLines} from './quote-lines'
import type {RenderedChunk, ReviewChunk} from './review-chunks'

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const

export type Severity = (typeof SEVERITIES)[number]

export const REPORT_SEVERITY: Severity = 'medium'
export const FAIL_SEVERITY: Severity = 'high'

// A placeholder such as "..." has no letter or digit, so it says nothing.
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u

export function hasLetterOrDigit(text: string): boolean {
  return LETTER_OR_DIGIT.test(text)
}

const proofQuoteSchema = z.object({
  claim: z.string().optional(),
  quote: z.string().optional(),
  file: z
    .object({
      path: z.string(),
      lines: z.object({first: z.int().positive(), last: z.int().positive()}).optional(),
    })
    .optional(),
  unresolvedPath: z.string().optional(),
})

export type ProofQuote = z.infer<typeof proofQuoteSchema>

const findingProofSchema = z.object({
  quotes: z.array(proofQuoteSchema),
  conclusion: z.string().optional(),
})

export type FindingProof = z.infer<typeof findingProofSchema>

export const modelFindingSchema = z.object({
  severity: z.enum(SEVERITIES),
  title: z.string().regex(LETTER_OR_DIGIT),
  body: z.string().regex(LETTER_OR_DIGIT),
  // A malformed finding fails the chunk review, so a missing value or one that
  // is not a boolean becomes false.
  checked: z.boolean().catch(false),
  // Saved answers from before this field do not have it.
  path: z.string().nullish(),
  label: z.int().positive(),
  endLabel: z.int().positive().nullish(),
  suggestion: z.string().nullish(),
  // Only the check of a finding sets it.
  proof: findingProofSchema.optional(),
})

export type ModelFinding = z.infer<typeof modelFindingSchema>

export const reviewerFindingSchema = modelFindingSchema.omit({proof: true})

export const FINDINGS_ANSWER_SHAPE: AnswerShape = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: {type: 'string', enum: SEVERITIES},
          title: {type: 'string'},
          body: {type: 'string'},
          checked: {type: 'boolean'},
          path: {type: 'string'},
          label: {type: 'integer'},
          endLabel: {type: 'integer'},
          suggestion: {type: 'string'},
        },
        required: ['severity', 'title', 'body', 'checked', 'path', 'label'],
      },
    },
  },
  required: ['findings'],
}

// The items stay plain JSON here, so that the caller can check each finding on
// its own. Then one malformed finding does not hide the valid ones.
const findingItemsSchema = z.preprocess(parseJsonArrayText, z.array(z.json()))

// A review model can send the list as JSON text, under the key `finding`, or
// under the key `answer`. These answers also count as a findings list.
const findingListSchema = z.union([
  z.object({findings: findingItemsSchema}),
  z.object({finding: findingItemsSchema}).transform(({finding}) => ({findings: finding})),
])

export const modelAnswerSchema = z.union([
  findingListSchema,
  z
    .object({answer: z.preprocess(parseJsonText, findingListSchema)})
    .transform(({answer}) => answer),
])

// A model that sends the list as JSON text can add text after the array: the
// braces of the object around it (`[{...}]}`), a closing Markdown fence, or
// prose such as "I'll report the empty list." It can also open the text with a
// Markdown fence. Only the array is parsed, from its `[` to the matching `]`.
function parseJsonArrayText(value: unknown): unknown {
  return typeof value === 'string' ? parseJsonText(leadingJsonArray(value)) : value
}

const LEADING_FENCE = /^\s*(?:```[a-z]*\n)?\s*/i

function leadingJsonArray(text: string): string {
  const start = LEADING_FENCE.exec(text)?.[0].length ?? 0
  if (text.charAt(start) !== '[') {
    return text
  }
  const end = closingBracketIndex(text, start)
  return end === undefined ? text : text.slice(start, end + 1)
}

function closingBracketIndex(text: string, start: number): number | undefined {
  let depth = 0
  let inString = false
  for (let index = start; index < text.length; index++) {
    const char = text.charAt(index)
    if (inString) {
      if (char === '\\') {
        index++
      } else if (char === '"') {
        inString = false
      }
    } else if (char === '"') {
      inString = true
    } else if (char === '[') {
      depth++
    } else if (char === ']') {
      depth--
      if (depth === 0) {
        return index
      }
    }
  }
  return undefined
}

function parseJsonText(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value
  }
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

export interface Finding {
  reviewerId: string
  path: string
  severity: Severity
  title: string
  body: string
  // The reviewer says that the code it saw shows the problem is real.
  checked: boolean
  startLine: number
  endLine: number
  suggestion?: string
  proof?: FindingProof
}

export interface IsAtLeastParams {
  severity: Severity
  threshold: Severity
}

export function isAtLeast({severity, threshold}: IsAtLeastParams): boolean {
  return SEVERITIES.indexOf(severity) <= SEVERITIES.indexOf(threshold)
}

export interface AnchorFindingsParams {
  reviewerId: string
  chunk: ReviewChunk
  rendered: RenderedChunk
  findings: readonly ModelFinding[]
}

// Limits on what one model answer can add to a review. They keep the findings
// within GitHub's limit of 65,536 characters for a comment and Cloudflare's
// limit of 1 MiB for a Workflow step result.
const MAX_FINDINGS_PER_ANSWER = 20
const MAX_TITLE_LENGTH = 200
const MAX_BODY_LENGTH = 3000
const MAX_SUGGESTION_LENGTH = 3000
const MAX_PROOF_QUOTES = 4
const MAX_CLAIM_LENGTH = 200
const MAX_QUOTE_LENGTH = 400
const MAX_CONCLUSION_LENGTH = 1300
const MAX_PROOF_PATH_LENGTH = 200

interface IsInChunkParams {
  chunk: ReviewChunk
  rendered: RenderedChunk
  finding: ModelFinding
}

// A finding about another file is not in the chunk, even with a label of the
// chunk. Its comment would show on an unrelated line.
function isInChunk({chunk, rendered, finding}: IsInChunkParams): boolean {
  return isSameFile({chunk, finding}) && rendered.newLineByLabel.has(finding.label)
}

export type PlacedFinding =
  | {outcome: 'kept'; finding: ModelFinding}
  | {outcome: 'repaired'; finding: ModelFinding; given: ModelFinding}
  | {outcome: 'dropped'; finding: ModelFinding; reason: 'other file' | 'label not in chunk'}

export interface PlaceFindingsParams {
  chunk: ReviewChunk
  rendered: RenderedChunk
  findings: readonly ModelFinding[]
}

// Models often give the file line number from a read_file result as the label.
// When a finding names the file of the chunk and its number is a new-file line
// of the chunk, the label of that line replaces the number.
export function placeFindings({chunk, rendered, findings}: PlaceFindingsParams): PlacedFinding[] {
  const labelByNewLine = new Map(
    [...rendered.newLineByLabel].map(([label, newLine]) => [newLine, label]),
  )
  return findings.map((finding): PlacedFinding => {
    if (!isSameFile({chunk, finding})) {
      return {outcome: 'dropped', finding, reason: 'other file'}
    }
    if (rendered.newLineByLabel.has(finding.label)) {
      return {outcome: 'kept', finding}
    }
    // Without a path, the number can be a line of another file that the model read.
    const label = finding.path === chunk.path ? labelByNewLine.get(finding.label) : undefined
    if (label === undefined) {
      return {outcome: 'dropped', finding, reason: 'label not in chunk'}
    }
    return {
      outcome: 'repaired',
      finding: {...finding, label, ...repairedEnd({finding, labelByNewLine})},
      given: finding,
    }
  })
}

interface RepairedEndParams {
  finding: ModelFinding
  labelByNewLine: ReadonlyMap<number, number>
}

// An end that is not a new-file line of the chunk is not certain, so the range
// becomes one line. A suggestion replaces the full range, so it goes too.
function repairedEnd({finding, labelByNewLine}: RepairedEndParams): Partial<ModelFinding> {
  const {endLabel} = finding
  if (endLabel === undefined || endLabel === null) {
    return {}
  }
  const label = labelByNewLine.get(endLabel)
  return label === undefined ? {endLabel: null, suggestion: null} : {endLabel: label}
}

interface IsSameFileParams {
  chunk: ReviewChunk
  finding: ModelFinding
}

function isSameFile({chunk, finding: {path}}: IsSameFileParams): boolean {
  return path === undefined || path === null || path === chunk.path
}

// Maps chunk-local labels back to new-file lines. A finding that is not in the
// chunk cannot become an inline comment, so it is dropped.
export function anchorFindings({
  reviewerId,
  chunk,
  rendered,
  findings,
}: AnchorFindingsParams): Finding[] {
  return findings
    .flatMap((finding) => {
      const startLine = rendered.newLineByLabel.get(finding.label)
      if (startLine === undefined || !isInChunk({chunk, rendered, finding})) {
        return []
      }
      const endLine = rangeEndLine({newLineByLabel: rendered.newLineByLabel, finding, startLine})
      const {suggestion, proof} = finding
      return [
        {
          reviewerId,
          path: chunk.path,
          severity: finding.severity,
          title: clip(finding.title, MAX_TITLE_LENGTH),
          body: clip(finding.body, MAX_BODY_LENGTH),
          checked: finding.checked,
          startLine,
          endLine: endLine ?? startLine,
          // A suggestion replaces the whole range that the model gave, so it does
          // not fit a range that was cut to its first line.
          ...(typeof suggestion === 'string' && endLine !== undefined && isUsable(suggestion)
            ? {suggestion}
            : {}),
          ...(proof === undefined ? {} : {proof: clipProof(withChunkLines({proof, chunk}))}),
        },
      ]
    })
    .toSorted(bySeverity)
    .slice(0, MAX_FINDINGS_PER_ANSWER)
}

// A cut suggestion would replace the lines with broken code. An empty
// suggestion deletes the lines, but any other one without a letter or digit,
// such as "...", would replace code with a placeholder.
function isUsable(suggestion: string): boolean {
  return (
    suggestion.length <= MAX_SUGGESTION_LENGTH &&
    (suggestion === '' || hasLetterOrDigit(suggestion))
  )
}

function clip(text: string, maxLength: number): string {
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 3)}...`
}

interface WithChunkLinesParams {
  proof: FindingProof
  chunk: ReviewChunk
}

// A saved review of a chunk that moved in its file has the same quotes on other
// lines, so each run finds the lines again. A check can give a label of the
// diff as a line number, so the lines that the app finds win.
function withChunkLines({proof, chunk}: WithChunkLinesParams): FindingProof {
  return {
    ...proof,
    quotes: proof.quotes.map((proofQuote) => {
      const {quote, file} = proofQuote
      if (quote === undefined || file?.path !== chunk.path) {
        return proofQuote
      }
      const lines = findQuoteLines({quote, hunks: chunk.hunks}) ?? file.lines
      return lines === undefined ? proofQuote : {...proofQuote, file: {...file, lines}}
    }),
  }
}

function clipProof({quotes, conclusion}: FindingProof): FindingProof {
  return {
    quotes: quotes.slice(0, MAX_PROOF_QUOTES).map(clipProofQuote),
    ...(conclusion === undefined ? {} : {conclusion: clip(conclusion, MAX_CONCLUSION_LENGTH)}),
  }
}

// A cut path names another file, so a file with a long path is left out.
function clipProofQuote({claim, quote, file, unresolvedPath}: ProofQuote): ProofQuote {
  return {
    ...(claim === undefined ? {} : {claim: clip(claim, MAX_CLAIM_LENGTH)}),
    ...(quote === undefined ? {} : {quote: clip(quote, MAX_QUOTE_LENGTH)}),
    ...(file === undefined || file.path.length > MAX_PROOF_PATH_LENGTH ? {} : {file}),
    ...(unresolvedPath === undefined
      ? {}
      : {unresolvedPath: clip(unresolvedPath, MAX_PROOF_PATH_LENGTH)}),
  }
}

export function bySeverity(a: {severity: Severity}, b: {severity: Severity}): number {
  return SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)
}

interface RangeEndLineParams {
  newLineByLabel: RenderedChunk['newLineByLabel']
  finding: ModelFinding
  startLine: number
}

function rangeEndLine({
  newLineByLabel,
  finding,
  startLine,
}: RangeEndLineParams): number | undefined {
  const {label, endLabel} = finding
  if (endLabel === undefined || endLabel === null) {
    return startLine
  }
  const endLine = newLineByLabel.get(endLabel)
  const endsAfterStart = endLabel >= label
  // In one hunk, each next label is the next file line.
  const staysInOneHunk = endLine !== undefined && endLine - startLine === endLabel - label
  return endsAfterStart && staysInOneHunk ? endLine : undefined
}

// One inline comment per line: when findings end on the same line, where GitHub
// shows the comment, the most severe finding wins. Findings whose ranges only
// overlap are all kept, so that a wide range does not hide other problems in it.
// Returns findings in severity order.
export function dedupeFindings(findings: readonly Finding[]): Finding[] {
  const keptByCommentLine = new Map<string, Finding>()
  for (const finding of findings.toSorted(bySeverity)) {
    const commentLine = `${finding.path}:${finding.endLine}`
    if (!keptByCommentLine.has(commentLine)) {
      keptByCommentLine.set(commentLine, finding)
    }
  }
  return [...keptByCommentLine.values()]
}

export interface ReviewOutcome {
  reported: Finding[]
  // The findings at or above the report severity whose `checked` is false. The
  // review does not post them.
  unchecked: Finding[]
  failed: boolean
}

export interface DecideOutcomeOptions {
  failedChunkReviewCount?: number
  lineTooLongCount?: number
}

// A review with a failed chunk is incomplete, so it fails even when no finding
// reaches the fail severity. A file with a diff line that is too long gets no
// review, so it also fails the review: such a line can hide a change. A finding that the reviewer did not check cannot
// fail the review, and it cannot hide a checked finding on the same line.
export function decideOutcome(
  findings: readonly Finding[],
  {failedChunkReviewCount = 0, lineTooLongCount = 0}: DecideOutcomeOptions = {},
): ReviewOutcome {
  const atReportSeverity = findings.filter((finding) =>
    isAtLeast({severity: finding.severity, threshold: REPORT_SEVERITY}),
  )
  const reported = dedupeFindings(atReportSeverity.filter((finding) => finding.checked))
  return {
    reported,
    unchecked: dedupeFindings(atReportSeverity.filter((finding) => !finding.checked)),
    failed:
      failedChunkReviewCount > 0 ||
      lineTooLongCount > 0 ||
      reported.some((finding) => isAtLeast({severity: finding.severity, threshold: FAIL_SEVERITY})),
  }
}
