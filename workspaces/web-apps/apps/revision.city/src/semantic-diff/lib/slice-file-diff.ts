import {
  type ChangeContent,
  type ContextContent,
  type FileDiffMetadata,
  type Hunk,
  processFile,
} from '@pierre/diffs'

import type {SymbolChange, SymbolRange} from '@/symbols/lib/code-symbol'

export type SymbolChangeRanges = Pick<SymbolChange, 'oldRange' | 'newRange'>

export interface SliceSymbolChangeDiffParams {
  fileDiff: FileDiffMetadata
  change: SymbolChangeRanges
  excludedChanges?: readonly SymbolChangeRanges[]
}

// Keeps the rows of `fileDiff` that are in `change` and in none of `excludedChanges`. A deleted row
// is in a change when its old line is in the old range. An added row is in it when its new line is
// in the new range, and a context row when either line is in its range. The result leaves out a
// hunk that has only context rows, and is `undefined` when no hunk is left.
export function sliceSymbolChangeDiff({
  fileDiff,
  change,
  excludedChanges = [],
}: SliceSymbolChangeDiffParams): FileDiffMetadata | undefined {
  return sliceFileDiff(
    fileDiff,
    (row) =>
      isRowInChange(row, change) &&
      !excludedChanges.some((excludedChange) => isRowInChange(row, excludedChange)),
  )
}

export interface SliceDiffOutsideSymbolChangesParams {
  fileDiff: FileDiffMetadata
  changes: readonly SymbolChangeRanges[]
}

// Keeps the rows of `fileDiff` that are in none of `changes`. The rules of `sliceSymbolChangeDiff`
// say when a row is in a change and which hunks the result leaves out.
export function sliceDiffOutsideSymbolChanges({
  fileDiff,
  changes,
}: SliceDiffOutsideSymbolChangesParams): FileDiffMetadata | undefined {
  return sliceFileDiff(fileDiff, (row) => !changes.some((change) => isRowInChange(row, change)))
}

// How many lines of one revision come before a row. A row with no line in the revision can sit
// anywhere among the changed lines next to it, so it has a range.
interface LinesBefore {
  min: number
  max: number
}

// One line of a hunk. The rows of a hunk come in the order of the unified view.
interface DiffRow {
  type: 'context' | 'deleted' | 'added'
  oldLinesBefore: LinesBefore
  newLinesBefore: LinesBefore
  text: string
  isLastLineWithoutNewline: boolean
}

const ROW_PREFIXES: Record<DiffRow['type'], string> = {context: ' ', deleted: '-', added: '+'}

// `processFile` needs file header lines before the first hunk. The result takes its file name from
// the input, not from these lines.
const DIFF_TEXT_FILE_HEADER = '--- file\n+++ file\n'

const NO_NEWLINE_MARKER = '\\ No newline at end of file\n'

// The result holds only kept rows, in hunks that `processFile` builds from diff text. This way every
// line count, start and index of the result agrees with its rows, as `@pierre/diffs` expects. The
// result does not copy the `cacheKey` of the input, because that key names the highlighted rows of
// the whole file diff.
function sliceFileDiff(
  fileDiff: FileDiffMetadata,
  isRowKept: (row: DiffRow) => boolean,
): FileDiffMetadata | undefined {
  const slicedHunks = fileDiff.hunks
    .flatMap((hunk) => groupIntoHunks(readHunkRows(fileDiff, hunk).filter(isRowKept)))
    .filter((hunk) => hunk.rows.some((row) => row.type !== 'context'))
  if (slicedHunks.length === 0) {
    return undefined
  }

  const slicedFileDiff = processFile(DIFF_TEXT_FILE_HEADER + slicedHunks.map(formatHunk).join(''))
  return (
    slicedFileDiff && {
      ...slicedFileDiff,
      name: fileDiff.name,
      prevName: fileDiff.prevName,
      lang: fileDiff.lang,
      type: fileDiff.type,
      mode: fileDiff.mode,
      prevMode: fileDiff.prevMode,
      newObjectId: fileDiff.newObjectId,
      prevObjectId: fileDiff.prevObjectId,
    }
  )
}

function readHunkRows(fileDiff: FileDiffMetadata, hunk: Hunk): DiffRow[] {
  return hunk.hunkContent.flatMap((content) =>
    content.type === 'change'
      ? readChangeRows(fileDiff, hunk, content)
      : readContextRows(fileDiff, hunk, content),
  )
}

function readContextRows(fileDiff: FileDiffMetadata, hunk: Hunk, content: ContextContent) {
  return lineIndexes(0, content.lines).map((offset): DiffRow => {
    const oldLineIndex = content.deletionLineIndex + offset
    const newLineIndex = content.additionLineIndex + offset
    return {
      type: 'context',
      oldLinesBefore: exactly(linesBeforeOldLine(hunk, oldLineIndex)),
      newLinesBefore: exactly(linesBeforeNewLine(hunk, newLineIndex)),
      text: fileDiff.deletionLines[oldLineIndex],
      isLastLineWithoutNewline:
        isLastOldLineWithoutNewline(hunk, oldLineIndex) ||
        isLastNewLineWithoutNewline(hunk, newLineIndex),
    }
  })
}

function readChangeRows(fileDiff: FileDiffMetadata, hunk: Hunk, content: ChangeContent) {
  const deletedLinesBefore = {
    min: linesBeforeOldLine(hunk, content.deletionLineIndex),
    max: linesBeforeOldLine(hunk, content.deletionLineIndex + content.deletions),
  }
  const addedLinesBefore = {
    min: linesBeforeNewLine(hunk, content.additionLineIndex),
    max: linesBeforeNewLine(hunk, content.additionLineIndex + content.additions),
  }
  const deletedRows = lineIndexes(content.deletionLineIndex, content.deletions).map(
    (lineIndex): DiffRow => ({
      type: 'deleted',
      oldLinesBefore: exactly(linesBeforeOldLine(hunk, lineIndex)),
      newLinesBefore: addedLinesBefore,
      text: fileDiff.deletionLines[lineIndex],
      isLastLineWithoutNewline: isLastOldLineWithoutNewline(hunk, lineIndex),
    }),
  )
  const addedRows = lineIndexes(content.additionLineIndex, content.additions).map(
    (lineIndex): DiffRow => ({
      type: 'added',
      oldLinesBefore: deletedLinesBefore,
      newLinesBefore: exactly(linesBeforeNewLine(hunk, lineIndex)),
      text: fileDiff.additionLines[lineIndex],
      isLastLineWithoutNewline: isLastNewLineWithoutNewline(hunk, lineIndex),
    }),
  )
  return [...deletedRows, ...addedRows]
}

function linesBeforeOldLine(hunk: Hunk, lineIndex: number): number {
  return (
    linesBeforeHunk(hunk.deletionStart, hunk.deletionCount) + lineIndex - hunk.deletionLineIndex
  )
}

function linesBeforeNewLine(hunk: Hunk, lineIndex: number): number {
  return (
    linesBeforeHunk(hunk.additionStart, hunk.additionCount) + lineIndex - hunk.additionLineIndex
  )
}

function isLastOldLineWithoutNewline(hunk: Hunk, lineIndex: number): boolean {
  return hunk.noEOFCRDeletions && lineIndex === hunk.deletionLineIndex + hunk.deletionCount - 1
}

function isLastNewLineWithoutNewline(hunk: Hunk, lineIndex: number): boolean {
  return hunk.noEOFCRAdditions && lineIndex === hunk.additionLineIndex + hunk.additionCount - 1
}

// A hunk header gives the first line of a side, or the line before an empty side.
function linesBeforeHunk(start: number, lineCount: number): number {
  return lineCount === 0 ? start : start - 1
}

function lineIndexes(firstLineIndex: number, lineCount: number): number[] {
  return Array.from({length: lineCount}, (_, offset) => firstLineIndex + offset)
}

function exactly(linesBefore: number): LinesBefore {
  return {min: linesBefore, max: linesBefore}
}

// The places in the two revisions where the next row of a hunk can go.
interface HunkEnd {
  oldLinesBefore: LinesBefore
  newLinesBefore: LinesBefore
}

interface SlicedHunk {
  rows: DiffRow[]
  end: HunkEnd
}

// A kept row joins the hunk before it when it can go at the end of that hunk in both revisions.
// This keeps the line numbers of each hunk free of gaps.
function groupIntoHunks(keptRows: readonly DiffRow[]): SlicedHunk[] {
  const hunks: SlicedHunk[] = []
  for (const row of keptRows) {
    const lastHunk = hunks.at(-1)
    const place = lastHunk && placeAtHunkEnd(lastHunk.end, row)
    if (lastHunk === undefined || place === undefined) {
      hunks.push({rows: [row], end: hunkEndAfter(row, row)})
    } else {
      lastHunk.rows.push(row)
      lastHunk.end = hunkEndAfter(row, place)
    }
  }
  return hunks
}

function placeAtHunkEnd(hunkEnd: HunkEnd, row: DiffRow): HunkEnd | undefined {
  const oldLinesBefore = overlap(hunkEnd.oldLinesBefore, row.oldLinesBefore)
  const newLinesBefore = overlap(hunkEnd.newLinesBefore, row.newLinesBefore)
  return oldLinesBefore && newLinesBefore && {oldLinesBefore, newLinesBefore}
}

function overlap(first: LinesBefore, second: LinesBefore): LinesBefore | undefined {
  const min = Math.max(first.min, second.min)
  const max = Math.min(first.max, second.max)
  return min <= max ? {min, max} : undefined
}

function hunkEndAfter(row: DiffRow, place: HunkEnd): HunkEnd {
  return {
    oldLinesBefore:
      row.type === 'added' ? place.oldLinesBefore : exactly(place.oldLinesBefore.min + 1),
    newLinesBefore:
      row.type === 'deleted' ? place.newLinesBefore : exactly(place.newLinesBefore.min + 1),
  }
}

// The lines of each revision in a hunk have no gaps, so the lines before the hunk are the lines
// before `end` minus `lineCount`. An empty side takes the first place that it can have.
function formatHunk({rows, end}: SlicedHunk): string {
  const oldLineCount = rows.filter((row) => row.type !== 'added').length
  const newLineCount = rows.filter((row) => row.type !== 'deleted').length
  const oldSide = formatHunkSide(end.oldLinesBefore.min - oldLineCount, oldLineCount)
  const newSide = formatHunkSide(end.newLinesBefore.min - newLineCount, newLineCount)
  return `@@ -${oldSide} +${newSide} @@\n${rows.map(formatRow).join('')}`
}

// The reverse of `linesBeforeHunk`.
function formatHunkSide(linesBefore: number, lineCount: number): string {
  const start = lineCount === 0 ? linesBefore : linesBefore + 1
  return `${start},${lineCount}`
}

function formatRow(row: DiffRow): string {
  const line = ROW_PREFIXES[row.type] + (row.text.endsWith('\n') ? row.text : `${row.text}\n`)
  return row.isLastLineWithoutNewline ? line + NO_NEWLINE_MARKER : line
}

function isRowInChange(row: DiffRow, change: SymbolChangeRanges): boolean {
  return (
    (row.type !== 'added' && isLineInRange(row.oldLinesBefore.min + 1, change.oldRange)) ||
    (row.type !== 'deleted' && isLineInRange(row.newLinesBefore.min + 1, change.newRange))
  )
}

function isLineInRange(line: number, range: SymbolRange | undefined): boolean {
  return range !== undefined && range.startLine <= line && line <= range.endLine
}
