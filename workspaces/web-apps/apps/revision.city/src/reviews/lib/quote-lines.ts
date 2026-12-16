import type {DiffLine, PatchHunk} from './patch-hunks'

export interface LineRange {
  first: number
  last: number
}

export interface FindQuoteLinesParams {
  quote: string
  hunks: readonly PatchHunk[]
}

const LINE_BREAK = /\r\n?|\n/
const WHITESPACE_RUN = /\s+/g

// A model can change the indent and the spaces of a line that it quotes.
function withSingleSpaces(text: string): string {
  return text.trim().replaceAll(WHITESPACE_RUN, ' ')
}

type NewFileLine = Exclude<DiffLine, {kind: 'removed'}>

function isNewFileLine(line: DiffLine): line is NewFileLine {
  return line.kind !== 'removed'
}

interface IsQuotedParams {
  line: NewFileLine | undefined
  quoted: string
}

// A model can quote a part of a line.
function isQuoted({line, quoted}: IsQuotedParams): boolean {
  if (line === undefined) {
    return false
  }
  const text = withSingleSpaces(line.text)
  return quoted === '' ? text === '' : text.includes(quoted)
}

// A quote that is in two places of the hunks has no lines, because either place
// can be the wrong one.
export function findQuoteLines({quote, hunks}: FindQuoteLinesParams): LineRange | undefined {
  if (quote.trim() === '') {
    return undefined
  }
  const quotedLines = quote.trim().split(LINE_BREAK).map(withSingleSpaces)
  const places = hunks.flatMap((hunk) => {
    const lines = hunk.lines.filter(isNewFileLine)
    return lines.flatMap((firstLine, start): LineRange[] =>
      quotedLines.every((quoted, offset) => isQuoted({line: lines[start + offset], quoted}))
        ? [{first: firstLine.newLine, last: firstLine.newLine + quotedLines.length - 1}]
        : [],
    )
  })
  return places.length === 1 ? places[0] : undefined
}
