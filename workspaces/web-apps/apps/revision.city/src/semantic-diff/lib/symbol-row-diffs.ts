import type {CodeViewItem, FileDiffMetadata, Hunk} from '@pierre/diffs'

import type {SymbolChange, SymbolRange} from '@/symbols/lib/code-symbol'
import type {Effect, SemanticDiffPage} from './semantic-diff-page'
import {sliceSymbolChangeDiff} from './slice-file-diff'

// Each diff that is open at first costs one highlight in the worker pool when the tab opens.
export const OPEN_AT_FIRST_MAX_CHANGED_LINE_COUNT = 40
export const OPEN_AT_FIRST_MAX_ROW_COUNT = 6

export interface SymbolRowDiffSource {
  readonly fileDiff: FileDiffMetadata
  readonly change: SymbolChange
  readonly innerRowChanges: readonly SymbolChange[]
}

export interface SymbolRowDiff extends SymbolRowDiffSource {
  readonly addedLineCount: number
  readonly deletedLineCount: number
  readonly isOpenAtFirst: boolean
}

export interface PlanSymbolRowDiffsParams {
  readonly items: readonly CodeViewItem<unknown>[]
  readonly page: SemanticDiffPage
}

// Only a row where no rule knows the effect opens at first: there, the code is the answer.
export function planSymbolRowDiffs({
  items,
  page,
}: PlanSymbolRowDiffsParams): ReadonlyMap<SymbolChange, SymbolRowDiff> {
  const rows = listSymbolRows(page)
  const fileByItemId = new Map(
    items.flatMap((item) =>
      item.type === 'diff'
        ? [
            [
              item.id,
              {
                fileDiff: item.fileDiff,
                rowChanges: rows.flatMap((row) => (row.itemId === item.id ? [row.change] : [])),
              },
            ] as const,
          ]
        : [],
    ),
  )
  const rowDiffs = rows.flatMap(({itemId, change, effect}) => {
    const file = fileByItemId.get(itemId)
    if (file === undefined) {
      return []
    }
    const {fileDiff, rowChanges} = file
    const innerRowChanges = rowChanges.filter(
      (other) =>
        other !== change &&
        liesInside({inner: other, outer: change}) &&
        !liesInside({inner: change, outer: other}),
    )
    const source = {fileDiff, change, innerRowChanges}
    const counts = countChangedLines(source)
    const changedLineCount = counts.addedLineCount + counts.deletedLineCount
    return changedLineCount === 0 ? [] : [{...source, ...counts, effect, changedLineCount}]
  })
  const openAtFirst = new Set(
    rowDiffs
      .filter(
        ({effect, changedLineCount}) =>
          effect === 'unknown' && changedLineCount <= OPEN_AT_FIRST_MAX_CHANGED_LINE_COUNT,
      )
      .slice(0, OPEN_AT_FIRST_MAX_ROW_COUNT),
  )
  return new Map(
    rowDiffs.map((rowDiff) => {
      const {fileDiff, change, innerRowChanges, addedLineCount, deletedLineCount} = rowDiff
      const isOpenAtFirst = openAtFirst.has(rowDiff)
      return [
        change,
        {fileDiff, change, innerRowChanges, addedLineCount, deletedLineCount, isOpenAtFirst},
      ]
    }),
  )
}

// The cache key lets the worker pool keep the highlight of a slice, as it does for a file.
export function sliceSymbolRowDiff({
  fileDiff,
  change,
  innerRowChanges,
}: SymbolRowDiffSource): FileDiffMetadata | undefined {
  const slice = sliceSymbolChangeDiff({fileDiff, change, excludedChanges: innerRowChanges})
  if (slice === undefined || fileDiff.cacheKey === undefined) {
    return slice
  }
  const rangeKeys = [change, ...innerRowChanges].map(
    ({oldRange, newRange}) => `${formatRange(oldRange)}/${formatRange(newRange)}`,
  )
  return {...slice, cacheKey: `${fileDiff.cacheKey}:symbol:${rangeKeys.join(':')}`}
}

interface SymbolRow {
  readonly itemId: string
  readonly change: SymbolChange
  readonly effect?: Effect
}

// The order of the page decides which rows open at first.
function listSymbolRows({
  publicSurface,
  movesAndRenames,
  insideFiles,
}: SemanticDiffPage): readonly SymbolRow[] {
  const publicSurfaceRows = publicSurface.flatMap((row): SymbolRow[] =>
    row.subject === 'symbolChange'
      ? [{itemId: row.file.itemId, change: row.change, effect: row.effect}]
      : [],
  )
  const otherRows = [...movesAndRenames, ...insideFiles].flatMap((entry): SymbolRow[] =>
    entry.subject === 'symbolChange' ? [{itemId: entry.file.itemId, change: entry.change}] : [],
  )
  return [...publicSurfaceRows, ...otherRows]
}

interface LiesInsideParams {
  readonly inner: SymbolChange
  readonly outer: SymbolChange
}

function liesInside({inner, outer}: LiesInsideParams): boolean {
  return (
    (inner.oldRange !== undefined || inner.newRange !== undefined) &&
    isRangeInside(inner.oldRange, outer.oldRange) &&
    isRangeInside(inner.newRange, outer.newRange)
  )
}

function isRangeInside(inner: SymbolRange | undefined, outer: SymbolRange | undefined): boolean {
  return (
    inner === undefined ||
    (outer !== undefined && outer.startLine <= inner.startLine && inner.endLine <= outer.endLine)
  )
}

interface ChangedLineCounts {
  readonly addedLineCount: number
  readonly deletedLineCount: number
}

// Counts the changed rows that `sliceSymbolRowDiff` keeps, from the line numbers of the hunks
// alone, so that a folded row costs no slice.
function countChangedLines({
  fileDiff,
  change,
  innerRowChanges,
}: SymbolRowDiffSource): ChangedLineCounts {
  const changeBlocks = fileDiff.hunks.flatMap((hunk) =>
    hunk.hunkContent.flatMap((content) => (content.type === 'change' ? [{hunk, content}] : [])),
  )
  const countLines = (
    linesOf: (block: ChangeBlock) => SymbolRange | undefined,
    rangeOf: (symbolChange: SymbolChange) => SymbolRange | undefined,
  ) =>
    changeBlocks.reduce(
      (sum, block) =>
        sum +
        countLinesInRange({
          lines: linesOf(block),
          range: rangeOf(change),
          excludedRanges: innerRowChanges.map(rangeOf),
        }),
      0,
    )
  return {
    addedLineCount: countLines(addedLinesOf, ({newRange}) => newRange),
    deletedLineCount: countLines(deletedLinesOf, ({oldRange}) => oldRange),
  }
}

interface ChangeBlock {
  readonly hunk: Hunk
  readonly content: Extract<Hunk['hunkContent'][number], {type: 'change'}>
}

function deletedLinesOf({hunk, content}: ChangeBlock): SymbolRange | undefined {
  const startLine = hunk.deletionStart + content.deletionLineIndex - hunk.deletionLineIndex
  return content.deletions === 0
    ? undefined
    : {startLine, endLine: startLine + content.deletions - 1}
}

function addedLinesOf({hunk, content}: ChangeBlock): SymbolRange | undefined {
  const startLine = hunk.additionStart + content.additionLineIndex - hunk.additionLineIndex
  return content.additions === 0
    ? undefined
    : {startLine, endLine: startLine + content.additions - 1}
}

interface CountLinesInRangeParams {
  readonly lines: SymbolRange | undefined
  readonly range: SymbolRange | undefined
  readonly excludedRanges: readonly (SymbolRange | undefined)[]
}

function countLinesInRange({lines, range, excludedRanges}: CountLinesInRangeParams): number {
  if (lines === undefined || range === undefined) {
    return 0
  }
  const startLine = Math.max(lines.startLine, range.startLine)
  const endLine = Math.min(lines.endLine, range.endLine)
  return Array.from(
    {length: Math.max(0, endLine - startLine + 1)},
    (_, offset) => startLine + offset,
  ).filter((line) => !excludedRanges.some((excludedRange) => isLineInRange(line, excludedRange)))
    .length
}

function isLineInRange(line: number, range: SymbolRange | undefined): boolean {
  return range !== undefined && range.startLine <= line && line <= range.endLine
}

function formatRange(range: SymbolRange | undefined): string {
  return range === undefined ? '' : `${range.startLine}-${range.endLine}`
}
