import {
  type Finding,
  type FindingProof,
  hasLetterOrDigit,
  type ProofQuote,
  type ReviewOutcome,
  SEVERITIES,
  type Severity,
} from './findings'
import type {GitHubRepository} from './github-api'
import {highlightLanguage} from './highlight-language'
import type {ChunkReviewCost, PullRequestReview} from './review-pull-request'
import {sha256Hex} from './sha256'

const ZERO_WIDTH_SPACE = '\u200B'

// GitHub shows each link to an issue or pull request in the timeline of that
// issue, but not a link through redirect.github.com. Markdown removes a
// backslash before "." or "/", so the pattern allows one there. GFM also links
// "www." after "_".
const GITHUB_HOST = /(?:(?<![\w.-])|(?<=_)(?=www))(?:www\\?\.)?github\\?\.com(?=\\?\/)/gi

// A zero-width space after "@", "#", "GH-", and "<" stops mentions, issue
// references, and HTML. One after the "&" of an entity stops an entity that
// decodes to one of those characters. One after the "]" of "](" or "]:" stops
// a link, an image, and a link definition, so that a link shows its address.
// The space is invisible, but it also goes into code spans and code blocks,
// and code that a reader copies keeps it.
const UNSAFE_MARKDOWN =
  /@(?=[a-z0-9])|#(?=\d)|GH\\?-(?=\d)|<(?=[a-z/!?])|&(?=#?[a-z0-9]+;)|\](?=[(:])/gi

// GitHub shows a code block whose info string is "suggestion" as a change that
// a reader can commit. The app adds a suggestion only after it checks the
// finding's lines, so model text must not add one.
const SUGGESTION_INFO = /(?<=(?:`{3,}|~{3,})[ \t]*)(?=suggestion)/gi

// The pull request's author can steer the model, so model text and file paths
// are untrusted. Do not neutralize a suggestion: GitHub commits its text as it
// is.
export function neutralizeMarkdown(text: string): string {
  return text
    .replaceAll(GITHUB_HOST, 'redirect.github.com')
    .replaceAll(SUGGESTION_INFO, ZERO_WIDTH_SPACE)
    .replaceAll(UNSAFE_MARKDOWN, (match) => `${match}${ZERO_WIDTH_SPACE}`)
}

export function oneLine(text: string): string {
  return text.replaceAll(/\s*[\r\n\u2028\u2029]\s*/g, ' ')
}

const FINGERPRINT_PATTERN = /^<!-- revision-city:([0-9a-f]{16}) -->/

// The line after the fingerprint, up to the title, as `formatFindingComment`
// writes it.
const HEAD_PATTERN = /^<!-- revision-city:[0-9a-f]{16} -->\n\n\*\*([a-z]+)\*\* \(([^()\s]+)\): /

// The name of a finding at one place, made when the app first posts the
// finding. A later finding at the place of the comment takes over the name from
// the comment, so the words of the two findings do not have to be the same.
export async function fingerprintFinding(finding: Finding): Promise<string> {
  const hash = await sha256Hex(
    JSON.stringify([
      finding.reviewerId,
      finding.path,
      finding.endLine,
      finding.title,
      finding.body,
    ]),
  )
  return hash.slice(0, 16)
}

// Reads the fingerprint only from the start of a comment, where the app puts
// it. Then model text later in the comment cannot add another one.
export function readFingerprint(commentBody: string): string | undefined {
  return FINGERPRINT_PATTERN.exec(commentBody)?.[1]
}

export interface FindingHead {
  severity: Severity
  reviewerId: string
}

// The app writes the start of a comment before the model text, so model text
// cannot change the severity and the reviewer that it names.
export function readFindingHead(commentBody: string): FindingHead | undefined {
  const match = HEAD_PATTERN.exec(commentBody)
  const severity = SEVERITIES.find((known) => known === match?.[1])
  return match === null || severity === undefined ? undefined : {severity, reviewerId: match[2]}
}

export interface FormatFindingCommentParams {
  finding: Finding
  fingerprint: string
  repository: GitHubRepository
  headSha: string
}

// The suggestion goes before the body, so that a code block that the body
// leaves open cannot take it in.
export function formatFindingComment({
  finding,
  fingerprint,
  repository,
  headSha,
}: FormatFindingCommentParams): string {
  const body = neutralizeMarkdown(finding.body)
  return [
    `<!-- revision-city:${fingerprint} -->`,
    `**${finding.severity}** (${finding.reviewerId}): ${neutralizeMarkdown(oneLine(finding.title))}`,
    ...(finding.suggestion === undefined ? [] : [suggestionBlock(finding.suggestion)]),
    body,
    ...(finding.proof === undefined
      ? []
      : [...hiddenFenceClosers(body), proofSection({proof: finding.proof, repository, headSha})]),
  ].join('\n\n')
}

const FENCES = [
  {character: '`', runs: /`+/g},
  {character: '~', runs: /~+/g},
] as const

const MIN_FENCE_LENGTH = 3

// GitHub hides an HTML comment. In an open code block, the first line of the
// comment is code, and the fence of the same kind closes the block.
function hiddenFenceClosers(text: string): string[] {
  return FENCES.flatMap(({character, runs}) => {
    const longest = longestRun(text, runs)
    return longest < MIN_FENCE_LENGTH ? [] : [`<!--\n${character.repeat(longest + 1)}\n<!-- -->`]
  })
}

interface ProofSectionParams {
  proof: FindingProof
  repository: GitHubRepository
  headSha: string
}

function proofSection({proof, repository, headSha}: ProofSectionParams): string {
  const headFilesUrl = [
    'https://github.com',
    ...[repository.owner, repository.name, 'blob', headSha].map(encodePathSegment),
  ].join('/')
  const items = proof.quotes.map((quote) => proofItem({quote, headFilesUrl}))
  const conclusion =
    proof.conclusion === undefined ? undefined : neutralizeMarkdown(proof.conclusion.trim())
  return [
    '<details>\n<summary>Proof</summary>',
    ...(items.length === 0 ? [] : [items.join('\n')]),
    ...(conclusion === undefined ? [] : [conclusion, ...hiddenFenceClosers(conclusion)]),
    '</details>',
  ].join('\n\n')
}

const QUOTE_WITHOUT_CLAIM = 'Quoted lines'

interface ProofItemParams {
  quote: ProofQuote
  headFilesUrl: string
}

function proofItem({
  quote: {claim, quote, file, unresolvedPath},
  headFilesUrl,
}: ProofItemParams): string {
  const shownFile =
    file === undefined
      ? unresolvedPath === undefined
        ? undefined
        : neutralizeMarkdown(codeSpan(oneLine(unresolvedPath)))
      : fileLink({file, headFilesUrl})
  const shownClaim =
    claim !== undefined && hasLetterOrDigit(claim)
      ? neutralizeMarkdown(oneLine(claim).trim())
      : QUOTE_WITHOUT_CLAIM
  return [
    `- **${shownClaim}**`,
    ...(shownFile === undefined ? [] : [`  - File: ${shownFile}`]),
    ...(quote === undefined
      ? []
      : ['  - Quote:', quoteBlock({quote, path: file?.path ?? unresolvedPath})]),
  ].join('\n')
}

// GitHub goes to a line of a rendered file, such as Markdown, only in the plain view.
const PLAIN_VIEW = '?plain=1'

interface FileLinkParams {
  file: NonNullable<ProofQuote['file']>
  headFilesUrl: string
}

function fileLink({file: {path, lines}, headFilesUrl}: FileLinkParams): string {
  const shownPath = neutralizeMarkdown(codeSpan(oneLine(path)))
  const address = `${headFilesUrl}/${path.split('/').map(encodePathSegment).join('/')}`
  if (lines === undefined) {
    return `[${shownPath}](${address})`
  }
  const range = lines.first === lines.last ? `L${lines.first}` : `L${lines.first}-L${lines.last}`
  return `[${shownPath} ${range}](${address}${PLAIN_VIEW}#${range})`
}

const LONE_SURROGATE = /\p{Surrogate}/gu
const REPLACEMENT_CHARACTER = String.fromCodePoint(0xfffd)

// `encodeURIComponent` keeps "(" and ")", which can end a Markdown link, and
// throws on half of a surrogate pair.
function encodePathSegment(segment: string): string {
  return encodeURIComponent(segment.replaceAll(LONE_SURROGATE, REPLACEMENT_CHARACTER))
    .replaceAll('(', '%28')
    .replaceAll(')', '%29')
}

const QUOTE_INDENT = '    '

// Markdown also ends a line at a carriage return.
const LINE_BREAK = /\r\n?|\n/

interface QuoteBlockParams {
  quote: string
  path: string | undefined
}

// The longer fence and the indent of the list item keep the quote in its code
// block, so the quote needs no zero-width spaces.
function quoteBlock({quote, path}: QuoteBlockParams): string {
  const fence = '`'.repeat(Math.max(2, longestBacktickRun(quote)) + 1)
  const language = path === undefined ? undefined : highlightLanguage(path)
  return [`${fence}${language ?? ''}`, ...quote.trimEnd().split(LINE_BREAK), fence]
    .map((line) => `${QUOTE_INDENT}${line}`)
    .join('\n')
}

// The fence is longer than each run of backticks in the suggestion, so that the
// suggestion cannot close it. An empty suggestion deletes the lines.
function suggestionBlock(suggestion: string): string {
  const fence = '`'.repeat(Math.max(2, longestBacktickRun(suggestion)) + 1)
  const code = suggestion.replace(/\n$/, '')
  return code === '' ? `${fence}suggestion\n${fence}` : `${fence}suggestion\n${code}\n${fence}`
}

// The fence is longer than each run of backticks in the text, so that the text
// cannot close the code span. A space keeps a backtick at an end of the text
// apart from the fence. Markdown does not show the space.
function codeSpan(text: string): string {
  const fence = '`'.repeat(longestBacktickRun(text) + 1)
  const padding = text.startsWith('`') || text.endsWith('`') ? ' ' : ''
  return `${fence}${padding}${text}${padding}${fence}`
}

function longestBacktickRun(text: string): number {
  return longestRun(text, /`+/g)
}

function longestRun(text: string, runs: RegExp): number {
  return Math.max(0, ...Array.from(text.matchAll(runs), ([run]) => run.length))
}

// One line: severity, place, reviewer, and title. The model text in it is not
// neutralized.
export function findingSummary(finding: Finding): string {
  const lines =
    finding.startLine === finding.endLine
      ? `${finding.endLine}`
      : `${finding.startLine}-${finding.endLine}`
  return `**${finding.severity}** ${codeSpan(`${oneLine(finding.path)}:${lines}`)} (${finding.reviewerId}): ${oneLine(finding.title)}`
}

function findingLine(finding: Finding): string {
  return `- ${findingSummary(finding)}`
}

export interface FormatReviewBodyParams {
  findings: readonly Finding[]
  inlineAccepted: boolean
}

export function formatReviewBody({findings, inlineAccepted}: FormatReviewBodyParams): string {
  const count = plural(findings.length, 'new finding')
  return inlineAccepted
    ? `Revision City posted ${count}. The Revision City check lists every finding.`
    : neutralizeMarkdown(
        [
          `Revision City posted ${count}. GitHub did not accept inline comments on these lines:`,
          '',
          ...findings.map(findingLine),
        ].join('\n'),
      )
}

// GitHub accepts at most 65,535 characters in each check run output field.
export const MAX_OUTPUT_CHARS = 65_000
const CUT_NOTE = '\n\n(Cut: the list is longer than a check run can show.)'
const MAX_FAILURE_CHARS = 300

export interface CheckRunOutput {
  title: string
  summary: string
  text?: string
}

export interface NotReviewedFile {
  path: string
  reason: string
}

export interface FormatCheckRunOutputParams {
  outcome: ReviewOutcome
  review: PullRequestReview
  notReviewed: readonly NotReviewedFile[]
  lineTooLongCount?: number
  postedCount: number
}

export function formatCheckRunOutput({
  outcome,
  review,
  notReviewed,
  lineTooLongCount = 0,
  postedCount,
}: FormatCheckRunOutputParams): CheckRunOutput {
  const counts = [
    ...(outcome.reported.length > 0 ? [plural(outcome.reported.length, 'finding')] : []),
    ...(outcome.unchecked.length > 0
      ? [plural(outcome.unchecked.length, 'unchecked finding')]
      : []),
    ...(review.failures.length > 0 ? [plural(review.failures.length, 'failed chunk review')] : []),
    ...(lineTooLongCount > 0 ? [`${plural(lineTooLongCount, 'file')} with a too-long line`] : []),
  ]
  const sections = [
    section('Findings', outcome.reported.map(findingLine)),
    section(
      'Failed chunk reviews',
      review.failures.map(
        ({path, reviewerId, error}) =>
          `- ${codeSpan(oneLine(path))} (${reviewerId}): ${codeSpan(oneLine(error).slice(0, MAX_FAILURE_CHARS))}`,
      ),
    ),
    section(
      'Not reviewed',
      notReviewed.map(({path, reason}) => `- ${codeSpan(oneLine(path))}: ${reason}`),
    ),
    section('Not checked, so not posted', outcome.unchecked.map(findingLine)),
    // Last, so that a cut removes the cheapest chunk reviews first.
    section('Cost per chunk review', costTable(review)),
  ].filter((text) => text !== '')
  return {
    title: counts.length > 0 ? counts.join(', ') : 'No findings',
    summary: [
      `${plural(review.chunkReviewCount, 'chunk review')}, ${review.cachedCount} from saved results, cost $${review.usage.costUsd.toFixed(4)}.`,
      `${plural(postedCount, 'new finding')} posted.`,
      'This check fails on a checked finding at high or above, on a failed chunk review, or on a file with a too-long diff line.',
    ].join(' '),
    ...(sections.length > 0 ? {text: clip(neutralizeMarkdown(sections.join('\n\n')))} : {}),
  }
}

// The total row goes first, so that a cut removes the cheapest chunk reviews
// and keeps the total.
function costTable({usage, costs}: PullRequestReview): string[] {
  if (costs.length === 0) {
    return []
  }
  return [
    '| Cost | Chunk | Reviewer | Prompt tokens | Completion tokens |',
    '| ---: | --- | --- | ---: | ---: |',
    `| **$${usage.costUsd.toFixed(4)}** | **Total** | | **${tokenCount(usage.promptTokens)}** | **${tokenCount(usage.completionTokens)}** |`,
    ...costs.toSorted((a, b) => b.usage.costUsd - a.usage.costUsd).map(costRow),
  ]
}

function costRow({path, part, reviewerId, cached, usage}: ChunkReviewCost): string {
  const chunk = `${escapeTableText(oneLine(path))}${part === undefined ? '' : ` part ${part}`}`
  const tokens = cached
    ? ['saved result', '']
    : [tokenCount(usage.promptTokens), tokenCount(usage.completionTokens)]
  return `| $${usage.costUsd.toFixed(4)} | ${chunk} | ${reviewerId} | ${tokens.join(' | ')} |`
}

// GitHub ends a table cell at each "|" that a backslash does not escape, also
// in a code span. A code span cannot escape a backslash, so the path "a\|b"
// escapes to "a\\|b", and its "|" still ends the cell. Plain text with a
// backslash before each punctuation character shows the text as it is.
function escapeTableText(text: string): string {
  return text.replaceAll(/[!-/:-@[-`{-~]/g, '\\$&')
}

function tokenCount(count: number): string {
  return count.toLocaleString('en-US')
}

function section(heading: string, lines: readonly string[]): string {
  return lines.length === 0 ? '' : [`### ${heading}`, '', ...lines].join('\n')
}

function clip(text: string): string {
  if (text.length <= MAX_OUTPUT_CHARS) {
    return text
  }
  const cut = text.slice(0, MAX_OUTPUT_CHARS - CUT_NOTE.length)
  return `${cut.slice(0, cut.lastIndexOf('\n'))}${CUT_NOTE}`
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}
