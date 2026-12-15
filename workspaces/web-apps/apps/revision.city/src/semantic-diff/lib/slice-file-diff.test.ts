import {DiffRowCursor, type FileDiffMetadata, processFile} from '@pierre/diffs'
import {expect, test} from 'vitest'

import {
  type SymbolChangeRanges,
  sliceDiffOutsideSymbolChanges,
  sliceSymbolChangeDiff,
} from './slice-file-diff'

function fileDiffOf(diffText: string, files?: {oldText: string; newText: string}) {
  const fileDiff = processFile(
    diffText,
    files && {
      oldFile: {name: 'old', contents: files.oldText},
      newFile: {name: 'new', contents: files.newText},
    },
  )
  if (fileDiff === undefined) {
    throw new Error('The test diff text has no file diff')
  }
  return fileDiff
}

function lines(...texts: string[]): string {
  return texts.map((text) => `${text}\n`).join('')
}

// One list of rows for each hunk, as the unified view of `@pierre/diffs` draws them: the prefix, the
// old and new line numbers, and the text.
function drawnRows(fileDiff: FileDiffMetadata | undefined): string[][] | undefined {
  if (fileDiff === undefined) {
    return undefined
  }
  const hunks: string[][] = fileDiff.hunks.map(() => [])
  const cursor = new DiffRowCursor({diff: fileDiff, diffStyle: 'unified'})
  while (cursor.next()) {
    hunks[cursor.hunkIndex].push(drawnRow(fileDiff, cursor))
  }
  return hunks
}

function drawnRow(fileDiff: FileDiffMetadata, cursor: DiffRowCursor): string {
  if (cursor.hasDeletion && cursor.hasAddition) {
    const isNewlineMissing = cursor.deletionNoEOFCR && cursor.additionNoEOFCR
    return formatDrawnRow(
      ` ${cursor.deletionLineNumber}/${cursor.additionLineNumber}`,
      fileDiff.deletionLines[cursor.deletionLineIndex],
      isNewlineMissing,
    )
  }
  if (cursor.hasDeletion) {
    return formatDrawnRow(
      `-${cursor.deletionLineNumber}`,
      fileDiff.deletionLines[cursor.deletionLineIndex],
      cursor.deletionNoEOFCR,
    )
  }
  return formatDrawnRow(
    `+${cursor.additionLineNumber}`,
    fileDiff.additionLines[cursor.additionLineIndex],
    cursor.additionNoEOFCR,
  )
}

function formatDrawnRow(head: string, text: string, isNewlineMissing: boolean): string {
  return `${head} ${text.trimEnd()}${isNewlineMissing ? ' (no newline)' : ''}`.trimEnd()
}

function ranges(oldLines?: [number, number], newLines?: [number, number]): SymbolChangeRanges {
  return {
    oldRange: oldLines && {startLine: oldLines[0], endLine: oldLines[1]},
    newRange: newLines && {startLine: newLines[0], endLine: newLines[1]},
  }
}

const SHAPES_DIFF = lines(
  'diff --git a/src/shapes.ts b/src/shapes.ts',
  'index 1111111..2222222 100644',
  '--- a/src/shapes.ts',
  '+++ b/src/shapes.ts',
  '@@ -1,9 +1,10 @@',
  "-import {floor} from './math'",
  "+import {round} from './math'",
  ' ',
  ' export function area(width, height) {',
  '-  return width * height',
  '+  const size = width * height',
  '+  return round(size)',
  ' }',
  ' ',
  ' export function perimeter(width, height) {',
  '-  return 2 * width + 2 * height',
  '+  return 2 * (width + height)',
  ' }',
  '@@ -20,6 +21,6 @@',
  ' export function scale(shape, factor) {',
  '   return {',
  '-    width: shape.width * factor,',
  '-    height: shape.height * factor,',
  '+    width: round(shape.width * factor),',
  '+    height: round(shape.height * factor),',
  '   }',
  ' }',
  '@@ -30,7 +31,7 @@',
  ' export function unit() {',
  '   return {width: 1, height: 1}',
  ' }',
  ' ',
  '-export function half(shape) {',
  '-  return scale(shape, 0.5)',
  '+export function double(shape) {',
  '+  return scale(shape, 2)',
  ' }',
)

const AREA = ranges([3, 5], [3, 6])
const PERIMETER = ranges([7, 9], [8, 10])
const SCALE = ranges([20, 25], [21, 26])
const UNIT = ranges([30, 32], [31, 33])
const HALF = ranges([34, 36])
const DOUBLE = ranges(undefined, [35, 37])

const SCALE_HUNK_ROWS = [
  ' 20/21 export function scale(shape, factor) {',
  ' 21/22   return {',
  '-22     width: shape.width * factor,',
  '-23     height: shape.height * factor,',
  '+23     width: round(shape.width * factor),',
  '+24     height: round(shape.height * factor),',
  ' 24/25   }',
  ' 25/26 }',
]

const UNIT_HUNK_ROWS = [
  ' 30/31 export function unit() {',
  ' 31/32   return {width: 1, height: 1}',
  ' 32/33 }',
  ' 33/34',
  '-34 export function half(shape) {',
  '-35   return scale(shape, 0.5)',
  '+35 export function double(shape) {',
  '+36   return scale(shape, 2)',
  ' 36/37 }',
]

test('sliceSymbolChangeDiff keeps a whole hunk when the symbol change holds it', () => {
  const sliced = sliceSymbolChangeDiff({fileDiff: fileDiffOf(SHAPES_DIFF), change: SCALE})

  expect(drawnRows(sliced)).toEqual([SCALE_HUNK_ROWS])
})

test('sliceSymbolChangeDiff cuts a hunk at its start', () => {
  const sliced = sliceSymbolChangeDiff({
    fileDiff: fileDiffOf(SHAPES_DIFF),
    change: ranges([1, 4], [1, 5]),
  })

  expect(drawnRows(sliced)).toEqual([
    [
      "-1 import {floor} from './math'",
      "+1 import {round} from './math'",
      ' 2/2',
      ' 3/3 export function area(width, height) {',
      '-4   return width * height',
      '+4   const size = width * height',
      '+5   return round(size)',
    ],
  ])
})

test('sliceSymbolChangeDiff cuts a hunk in its middle', () => {
  const sliced = sliceSymbolChangeDiff({fileDiff: fileDiffOf(SHAPES_DIFF), change: AREA})

  expect(drawnRows(sliced)).toEqual([
    [
      ' 3/3 export function area(width, height) {',
      '-4   return width * height',
      '+4   const size = width * height',
      '+5   return round(size)',
      ' 5/6 }',
    ],
  ])
})

test('sliceSymbolChangeDiff cuts a hunk at its end', () => {
  const sliced = sliceSymbolChangeDiff({fileDiff: fileDiffOf(SHAPES_DIFF), change: PERIMETER})

  expect(drawnRows(sliced)).toEqual([
    [
      ' 7/8 export function perimeter(width, height) {',
      '-8   return 2 * width + 2 * height',
      '+9   return 2 * (width + height)',
      ' 9/10 }',
    ],
  ])
})

test('sliceSymbolChangeDiff gives the derived fields of the kept rows', () => {
  const sliced = sliceSymbolChangeDiff({fileDiff: fileDiffOf(SHAPES_DIFF), change: AREA})
  const deletionLines = lines(
    'export function area(width, height) {',
    '  return width * height',
    '}',
  )
  const additionLines = lines(
    'export function area(width, height) {',
    '  const size = width * height',
    '  return round(size)',
    '}',
  )

  expect(sliced).toMatchObject({
    name: 'src/shapes.ts',
    type: 'change',
    prevObjectId: '1111111',
    newObjectId: '2222222',
    mode: '100644',
    isPartial: true,
    splitLineCount: 6,
    unifiedLineCount: 7,
    deletionLines: deletionLines.split(/(?<=\n)/),
    additionLines: additionLines.split(/(?<=\n)/),
    deletionCharacterCount: deletionLines.length,
    additionCharacterCount: additionLines.length,
  })
  expect(sliced?.hunks).toMatchObject([
    {
      collapsedBefore: 2,
      deletionStart: 3,
      deletionCount: 3,
      deletionLines: 1,
      deletionLineIndex: 0,
      additionStart: 3,
      additionCount: 4,
      additionLines: 2,
      additionLineIndex: 0,
      splitLineStart: 2,
      splitLineCount: 4,
      unifiedLineStart: 2,
      unifiedLineCount: 5,
    },
  ])
})

test('sliceSymbolChangeDiff gives undefined for a range between two hunks', () => {
  const sliced = sliceSymbolChangeDiff({
    fileDiff: fileDiffOf(SHAPES_DIFF),
    change: ranges([12, 18], [13, 19]),
  })

  expect(sliced).toBeUndefined()
})

test('sliceSymbolChangeDiff keeps the added rows of an added symbol', () => {
  const sliced = sliceSymbolChangeDiff({fileDiff: fileDiffOf(SHAPES_DIFF), change: DOUBLE})

  expect(drawnRows(sliced)).toEqual([
    ['+35 export function double(shape) {', '+36   return scale(shape, 2)', ' 36/37 }'],
  ])
})

test('sliceSymbolChangeDiff keeps the deleted rows of a deleted symbol', () => {
  const sliced = sliceSymbolChangeDiff({fileDiff: fileDiffOf(SHAPES_DIFF), change: HALF})

  expect(drawnRows(sliced)).toEqual([
    ['-34 export function half(shape) {', '-35   return scale(shape, 0.5)', ' 36/37 }'],
  ])
})

test('sliceSymbolChangeDiff keeps the rows of one symbol in one hunk next to the rows of another', () => {
  const fileDiff = fileDiffOf(
    lines(
      'diff --git a/src/values.ts b/src/values.ts',
      '--- a/src/values.ts',
      '+++ b/src/values.ts',
      '@@ -1,4 +1,4 @@',
      ' export const first = 1',
      '-export const second = 2',
      '-export const third = 3',
      '+export const second = 20',
      '+export const third = 30',
      ' export const last = 4',
    ),
  )

  const second = sliceSymbolChangeDiff({fileDiff, change: ranges([2, 2], [2, 2])})
  const third = sliceSymbolChangeDiff({fileDiff, change: ranges([3, 3], [3, 3])})

  expect(drawnRows(second)).toEqual([['-2 export const second = 2', '+2 export const second = 20']])
  expect(drawnRows(third)).toEqual([['-3 export const third = 3', '+3 export const third = 30']])
})

test('sliceSymbolChangeDiff puts the two places of a moved symbol in two hunks', () => {
  const fileDiff = fileDiffOf(
    lines(
      'diff --git a/src/order.ts b/src/order.ts',
      '--- a/src/order.ts',
      '+++ b/src/order.ts',
      '@@ -1,11 +1,11 @@',
      ' export function first() {',
      '   return 1',
      ' }',
      ' ',
      '-export function second() {',
      '-  return 2',
      '+export function third() {',
      '+  return 3',
      ' }',
      ' ',
      '-export function third() {',
      '-  return 3',
      '+export function second() {',
      '+  return 2',
      ' }',
    ),
  )

  const sliced = sliceSymbolChangeDiff({fileDiff, change: ranges([5, 7], [9, 11])})

  expect(drawnRows(sliced)).toEqual([
    ['-5 export function second() {', '-6   return 2', ' 7/7 }'],
    ['+9 export function second() {', '+10   return 2', ' 11/11 }'],
  ])
})

const COUNTER_DIFF = lines(
  'diff --git a/src/counter.ts b/src/counter.ts',
  '--- a/src/counter.ts',
  '+++ b/src/counter.ts',
  '@@ -1,8 +1,8 @@',
  ' export class Counter {',
  '-  count = 0',
  '+  count = 1',
  ' ',
  '   increment() {',
  '-    this.count += 1',
  '+    this.count += 2',
  '   }',
  ' ',
  '   reset() {',
)

const COUNTER = ranges([1, 11], [1, 11])
const INCREMENT = ranges([4, 6], [4, 6])
const RESET = ranges([8, 10], [8, 10])

const INCREMENT_ROWS = [
  ' 4/4   increment() {',
  '-5     this.count += 1',
  '+5     this.count += 2',
  ' 6/6   }',
]

test('sliceSymbolChangeDiff leaves out the rows of a nested symbol change', () => {
  const fileDiff = fileDiffOf(COUNTER_DIFF)

  const outer = sliceSymbolChangeDiff({fileDiff, change: COUNTER, excludedChanges: [INCREMENT]})
  const nested = sliceSymbolChangeDiff({fileDiff, change: INCREMENT})

  expect(drawnRows(outer)).toEqual([
    [' 1/1 export class Counter {', '-2   count = 0', '+2   count = 1', ' 3/3'],
  ])
  expect(drawnRows(nested)).toEqual([INCREMENT_ROWS])
})

function counterText(initialCount: number, step: number): string {
  return lines(
    'export class Counter {',
    `  count = ${initialCount}`,
    '',
    '  increment() {',
    `    this.count += ${step}`,
    '  }',
    '',
    '  reset() {',
    '    this.count = 0',
    '  }',
    '}',
  )
}

test('sliceSymbolChangeDiff cuts a complete file diff the same way as a partial one', () => {
  const fileDiff = fileDiffOf(COUNTER_DIFF, {
    oldText: counterText(0, 1),
    newText: counterText(1, 2),
  })

  const sliced = sliceSymbolChangeDiff({fileDiff, change: INCREMENT})

  expect(fileDiff.isPartial).toBe(false)
  expect(sliced?.isPartial).toBe(true)
  expect(drawnRows(sliced)).toEqual([INCREMENT_ROWS])
  expect(sliceSymbolChangeDiff({fileDiff, change: RESET})).toBeUndefined()
})

test('sliceSymbolChangeDiff keeps the missing newline of a kept last row', () => {
  const fileDiff = fileDiffOf(
    lines(
      'diff --git a/src/values.ts b/src/values.ts',
      '--- a/src/values.ts',
      '+++ b/src/values.ts',
      '@@ -1,2 +1,2 @@',
      ' export const first = 1',
      '-export const last = 2',
      '\\ No newline at end of file',
      '+export const last = 3',
      '\\ No newline at end of file',
    ),
  )

  const lastValue = sliceSymbolChangeDiff({fileDiff, change: ranges([2, 2], [2, 2])})

  expect(drawnRows(lastValue)).toEqual([
    ['-2 export const last = 2 (no newline)', '+2 export const last = 3 (no newline)'],
  ])
})

test('sliceSymbolChangeDiff keeps the missing newline of a kept last context row', () => {
  const fileDiff = fileDiffOf(
    lines(
      'diff --git a/src/values.ts b/src/values.ts',
      '--- a/src/values.ts',
      '+++ b/src/values.ts',
      '@@ -1,3 +1,3 @@',
      '-export const first = 1',
      '+export const first = 2',
      ' export const second = 2',
      ' export const last = 3',
      '\\ No newline at end of file',
    ),
  )

  const allValues = sliceSymbolChangeDiff({fileDiff, change: ranges([1, 3], [1, 3])})
  const firstValue = sliceSymbolChangeDiff({fileDiff, change: ranges([1, 1], [1, 1])})

  expect(drawnRows(allValues)).toEqual([
    [
      '-1 export const first = 1',
      '+1 export const first = 2',
      ' 2/2 export const second = 2',
      ' 3/3 export const last = 3 (no newline)',
    ],
  ])
  expect(drawnRows(firstValue)).toEqual([
    ['-1 export const first = 1', '+1 export const first = 2'],
  ])
})

test('sliceSymbolChangeDiff cuts a new file to one added symbol', () => {
  const fileDiff = fileDiffOf(
    lines(
      'diff --git a/src/numbers.ts b/src/numbers.ts',
      'new file mode 100644',
      'index 0000000..3333333',
      '--- /dev/null',
      '+++ b/src/numbers.ts',
      '@@ -0,0 +1,7 @@',
      '+export function one() {',
      '+  return 1',
      '+}',
      '+',
      '+export function two() {',
      '+  return 2',
      '+}',
    ),
  )

  const sliced = sliceSymbolChangeDiff({fileDiff, change: ranges(undefined, [5, 7])})

  expect(sliced?.type).toBe('new')
  expect(sliced?.hunks).toMatchObject([
    {deletionStart: 0, deletionCount: 0, additionStart: 5, additionCount: 3, collapsedBefore: 4},
  ])
  expect(drawnRows(sliced)).toEqual([['+5 export function two() {', '+6   return 2', '+7 }']])
})

test('sliceSymbolChangeDiff keeps the names and the change type of a renamed file', () => {
  const fileDiff = fileDiffOf(
    lines(
      'diff --git a/src/old-name.ts b/src/new-name.ts',
      'similarity index 80%',
      'rename from src/old-name.ts',
      'rename to src/new-name.ts',
      'index 4444444..5555555 100644',
      '--- a/src/old-name.ts',
      '+++ b/src/new-name.ts',
      '@@ -1,2 +1,2 @@',
      ' export const name = 1',
      '-export const value = 1',
      '+export const value = 2',
    ),
  )

  const sliced = sliceSymbolChangeDiff({fileDiff, change: ranges([2, 2], [2, 2])})

  expect(sliced).toMatchObject({
    name: 'src/new-name.ts',
    prevName: 'src/old-name.ts',
    type: 'rename-changed',
    prevObjectId: '4444444',
    newObjectId: '5555555',
  })
})

test('sliceDiffOutsideSymbolChanges keeps the rows outside two symbol changes', () => {
  const sliced = sliceDiffOutsideSymbolChanges({
    fileDiff: fileDiffOf(SHAPES_DIFF),
    changes: [AREA, PERIMETER],
  })

  expect(drawnRows(sliced)).toEqual([
    ["-1 import {floor} from './math'", "+1 import {round} from './math'", ' 2/2'],
    SCALE_HUNK_ROWS,
    UNIT_HUNK_ROWS,
  ])
})

test('sliceDiffOutsideSymbolChanges gives undefined when every changed row is in a symbol', () => {
  const sliced = sliceDiffOutsideSymbolChanges({
    fileDiff: fileDiffOf(COUNTER_DIFF),
    changes: [COUNTER],
  })

  expect(sliced).toBeUndefined()
})

test('sliceDiffOutsideSymbolChanges keeps every row when there are no symbol changes', () => {
  const fileDiff = fileDiffOf(SHAPES_DIFF)

  const sliced = sliceDiffOutsideSymbolChanges({fileDiff, changes: []})

  expect(sliced).toEqual(fileDiff)
})

test('the slices never change the file diff that they read', () => {
  const fileDiff = fileDiffOf(SHAPES_DIFF)
  const copy = structuredClone(fileDiff)

  sliceSymbolChangeDiff({fileDiff, change: AREA, excludedChanges: [UNIT]})
  sliceDiffOutsideSymbolChanges({fileDiff, changes: [SCALE, HALF, DOUBLE]})

  expect(fileDiff).toEqual(copy)
})

test.each([
  {
    name: 'a pure rename',
    diffText: lines(
      'diff --git a/src/before.ts b/src/after.ts',
      'similarity index 100%',
      'rename from src/before.ts',
      'rename to src/after.ts',
    ),
  },
  {
    name: 'a binary file',
    diffText: lines(
      'diff --git a/logo.png b/logo.png',
      'index 6666666..7777777 100644',
      'Binary files a/logo.png and b/logo.png differ',
    ),
  },
])('the slices of $name give undefined', ({diffText}) => {
  const fileDiff = fileDiffOf(diffText)

  expect(fileDiff.hunks).toEqual([])
  expect(sliceDiffOutsideSymbolChanges({fileDiff, changes: []})).toBeUndefined()
  expect(sliceSymbolChangeDiff({fileDiff, change: ranges([1, 9], [1, 9])})).toBeUndefined()
})
