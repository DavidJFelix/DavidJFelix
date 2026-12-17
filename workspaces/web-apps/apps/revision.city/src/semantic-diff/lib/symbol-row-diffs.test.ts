import {type CodeViewItem, DiffRowCursor, type FileDiffMetadata, processFile} from '@pierre/diffs'
import {expect, test} from 'vitest'

import type {SymbolChange} from '@/symbols/lib/code-symbol'
import type {SymbolDiffEntry} from '@/symbols/state/symbol-diffs-store'
import {buildSemanticDiffFileDiffs} from './semantic-diff-file-diffs'
import {buildSemanticDiffPage} from './semantic-diff-page'
import {
  OPEN_AT_FIRST_MAX_CHANGED_LINE_COUNT,
  OPEN_AT_FIRST_MAX_ROW_COUNT,
  planSymbolRowDiffs,
  type SymbolRowDiff,
  sliceSymbolRowDiff,
} from './symbol-row-diffs'

const SHAPES_PATH = 'src/shapes.ts'

const SHAPES_PATCH = [
  `diff --git a/${SHAPES_PATH} b/${SHAPES_PATH}`,
  'index 3ba7ee7..09ee7c5 100644',
  `--- a/${SHAPES_PATH}`,
  `+++ b/${SHAPES_PATH}`,
  '@@ -1,14 +1,20 @@',
  ' export class Circle {',
  "+  readonly kind = 'round'",
  '   area() {',
  '-    return 3 * this.r * this.r',
  '+    return Math.PI * this.r * this.r',
  '   }',
  '   name() {',
  "     return 'circle'",
  '   }',
  ' }',
  '-export function greet(name: string) {',
  '+export function welcome(name: string) {',
  '   return name',
  ' }',
  ' export function total(values: number[]) {',
  '-  return values.length',
  '+  return values.reduce((sum, value) => sum + value, 0)',
  '+}',
  '+export class Square {',
  '+  area() {',
  '+    return this.side * this.side',
  '+  }',
  ' }',
  '',
].join('\n')

const lines = (startLine: number, endLine: number) => ({startLine, endLine})

function exported(change: Omit<SymbolChange, 'kind' | 'name'> & Partial<SymbolChange>) {
  return {kind: 'function', name: change.qualifiedName, isExported: true, ...change} as const
}

const CIRCLE = exported({
  type: 'modified',
  kind: 'class',
  qualifiedName: 'Circle',
  oldRange: lines(1, 8),
  newRange: lines(1, 9),
})

const CIRCLE_AREA = exported({
  type: 'modified',
  kind: 'method',
  qualifiedName: 'Circle.area',
  oldRange: lines(2, 4),
  newRange: lines(3, 5),
  oldDeclaration: 'area()',
  newDeclaration: 'area()',
})

const WELCOME = exported({
  type: 'renamed',
  qualifiedName: 'welcome',
  previousQualifiedName: 'greet',
  oldRange: lines(9, 11),
  newRange: lines(10, 12),
})

const TOTAL = exported({
  type: 'modified',
  qualifiedName: 'total',
  oldRange: lines(12, 14),
  newRange: lines(13, 15),
  oldDeclaration: 'export function total(values: number[])',
  newDeclaration: 'export function total(values: number[])',
})

const SQUARE = exported({
  type: 'added',
  kind: 'class',
  qualifiedName: 'Square',
  newRange: lines(16, 20),
})

const SQUARE_AREA = exported({
  type: 'added',
  kind: 'method',
  qualifiedName: 'Square.area',
  newRange: lines(17, 19),
})

const SHAPES_CHANGES = [CIRCLE, CIRCLE_AREA, WELCOME, TOTAL, SQUARE, SQUARE_AREA]

function fileDiffOf(diffText: string, cacheKey?: string): FileDiffMetadata {
  const fileDiff = processFile(diffText, cacheKey === undefined ? undefined : {cacheKey})
  if (fileDiff === undefined) {
    throw new Error('The test diff text has no file diff')
  }
  return fileDiff
}

function diffItem(id: string, diffText: string, cacheKey?: string): CodeViewItem<unknown> {
  return {id, type: 'diff', fileDiff: fileDiffOf(diffText, cacheKey)}
}

function readEntry(itemId: string, changes: readonly SymbolChange[]): SymbolDiffEntry {
  const summary = {added: 0, deleted: 0, modified: 0, moved: 0, renamed: 0}
  return {
    itemId,
    name: itemId,
    status: 'ready',
    diff: {path: itemId, language: 'typescript', changes, summary},
  }
}

interface PlanParams {
  changes: readonly SymbolChange[]
  diffText?: string
  cacheKey?: string
}

function planOf({changes, diffText = SHAPES_PATCH, cacheKey}: PlanParams) {
  const items = [diffItem(SHAPES_PATH, diffText, cacheKey)]
  const symbolDiffEntries = [readEntry(SHAPES_PATH, changes)]
  const page = buildSemanticDiffPage({
    fileDiffs: buildSemanticDiffFileDiffs({items, symbolDiffEntries}),
  })
  return planSymbolRowDiffs({items, page})
}

function rowDiffOf(plan: ReadonlyMap<SymbolChange, SymbolRowDiff>, change: SymbolChange) {
  const rowDiff = plan.get(change)
  if (rowDiff === undefined) {
    throw new Error(`No diff for the row of ${change.qualifiedName}`)
  }
  return rowDiff
}

// The rows of a slice as the unified view draws them: the prefix, the old and new line numbers, and
// the text. One list for each hunk.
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
    const text = fileDiff.deletionLines[cursor.deletionLineIndex]
    return `${cursor.deletionLineNumber}/${cursor.additionLineNumber} ${text.trim()}`
  }
  if (cursor.hasDeletion) {
    return `-${cursor.deletionLineNumber} ${fileDiff.deletionLines[cursor.deletionLineIndex].trim()}`
  }
  return `+${cursor.additionLineNumber} ${fileDiff.additionLines[cursor.additionLineIndex].trim()}`
}

function drawnRowsOf(plan: ReadonlyMap<SymbolChange, SymbolRowDiff>, change: SymbolChange) {
  return drawnRows(sliceSymbolRowDiff(rowDiffOf(plan, change)))
}

test('a function with a changed body shows its changed lines with their real line numbers', () => {
  const plan = planOf({changes: SHAPES_CHANGES})

  expect(drawnRowsOf(plan, TOTAL)).toEqual([
    [
      '12/13 export function total(values: number[]) {',
      '-13 return values.length',
      '+14 return values.reduce((sum, value) => sum + value, 0)',
      '+15 }',
    ],
  ])
  expect(rowDiffOf(plan, TOTAL)).toMatchObject({addedLineCount: 2, deletedLineCount: 1})
})

test('a class shows its own lines, and its method with a row of its own shows the rest', () => {
  const plan = planOf({changes: SHAPES_CHANGES})

  expect(drawnRowsOf(plan, CIRCLE)).toEqual([
    ['1/1 export class Circle {', "+2 readonly kind = 'round'"],
  ])
  expect(drawnRowsOf(plan, CIRCLE_AREA)).toEqual([
    [
      '2/3 area() {',
      '-3 return 3 * this.r * this.r',
      '+4 return Math.PI * this.r * this.r',
      '4/5 }',
    ],
  ])
  expect(rowDiffOf(plan, CIRCLE).innerRowChanges).toEqual([CIRCLE_AREA])
  expect(rowDiffOf(plan, CIRCLE_AREA).innerRowChanges).toEqual([])
})

test('a class whose changed lines all belong to members with rows of their own has no diff', () => {
  const kind = exported({
    type: 'added',
    kind: 'property',
    qualifiedName: 'Circle.kind',
    newRange: lines(2, 2),
  })
  const plan = planOf({changes: [CIRCLE, CIRCLE_AREA, kind]})

  expect(plan.has(CIRCLE)).toBe(false)
  expect(drawnRowsOf(plan, kind)).toEqual([["+2 readonly kind = 'round'"]])
})

test('a renamed function with the same body shows only the line of its name', () => {
  const plan = planOf({changes: SHAPES_CHANGES})

  expect(drawnRowsOf(plan, WELCOME)).toEqual([
    [
      '-9 export function greet(name: string) {',
      '+10 export function welcome(name: string) {',
      '10/11 return name',
      '11/12 }',
    ],
  ])
  expect(rowDiffOf(plan, WELCOME)).toMatchObject({addedLineCount: 1, deletedLineCount: 1})
})

test('an added class shows all its lines, the lines of its nested methods too', () => {
  const plan = planOf({changes: SHAPES_CHANGES})

  expect(drawnRowsOf(plan, SQUARE)).toEqual([
    [
      '+16 export class Square {',
      '+17 area() {',
      '+18 return this.side * this.side',
      '+19 }',
      '14/20 }',
    ],
  ])
  expect(rowDiffOf(plan, SQUARE)).toMatchObject({addedLineCount: 4, deletedLineCount: 0})
  expect(plan.has(SQUARE_AREA)).toBe(false)
})

test('a change with no changed line has no diff', () => {
  const name = exported({
    type: 'modified',
    kind: 'method',
    qualifiedName: 'Circle.name',
    oldRange: lines(5, 7),
    newRange: lines(6, 8),
  })
  const plan = planOf({changes: [name]})

  expect(plan.has(name)).toBe(false)
  expect(
    sliceSymbolRowDiff({
      fileDiff: fileDiffOf(SHAPES_PATCH),
      change: name,
      innerRowChanges: [],
    }),
  ).toBeUndefined()
})

test('a change with no line range has no diff', () => {
  const unplaced = exported({type: 'modified', kind: 'class', qualifiedName: 'Circle'})

  expect(planOf({changes: [unplaced]}).has(unplaced)).toBe(false)
})

test('two changes on the same lines both show the lines', () => {
  const twin = exported({...TOTAL, qualifiedName: 'total#2'})
  const plan = planOf({changes: [TOTAL, twin]})

  expect(rowDiffOf(plan, TOTAL).innerRowChanges).toEqual([])
  expect(drawnRowsOf(plan, twin)).toEqual(drawnRowsOf(plan, TOTAL))
})

test('the line counts are the changed lines of the slice', () => {
  const plan = planOf({changes: SHAPES_CHANGES})

  for (const rowDiff of plan.values()) {
    const slice = sliceSymbolRowDiff(rowDiff)
    expect({
      addedLineCount: slice?.hunks.reduce((sum, hunk) => sum + hunk.additionLines, 0),
      deletedLineCount: slice?.hunks.reduce((sum, hunk) => sum + hunk.deletionLines, 0),
    }).toEqual({addedLineCount: rowDiff.addedLineCount, deletedLineCount: rowDiff.deletedLineCount})
  }
})

test('the rows that move, rename or change inside a file have a diff too', () => {
  const insideTotal = {...TOTAL, isExported: false}
  const renamedOnly = {...WELCOME, isExported: false}
  const plan = planOf({changes: [insideTotal, renamedOnly]})

  expect(rowDiffOf(plan, insideTotal)).toMatchObject({addedLineCount: 2, isOpenAtFirst: false})
  expect(rowDiffOf(plan, renamedOnly)).toMatchObject({addedLineCount: 1, isOpenAtFirst: false})
})

test('each symbol row reads the diff of its own file, and a file row has no diff', () => {
  const newPath = 'src/flags.ts'
  const deletedPath = 'src/legacy.ts'
  const flags = exported({
    type: 'added',
    kind: 'constant',
    qualifiedName: 'FLAGS',
    newRange: lines(1, 1),
  })
  const defaults = {...flags, qualifiedName: 'DEFAULTS', newRange: lines(2, 2), isExported: false}
  const legacy = exported({type: 'deleted', qualifiedName: 'legacy', oldRange: lines(2, 3)})
  const items = [
    diffItem(SHAPES_PATH, SHAPES_PATCH),
    diffItem(
      newPath,
      [
        `diff --git a/${newPath} b/${newPath}`,
        'new file mode 100644',
        '--- /dev/null',
        `+++ b/${newPath}`,
        '@@ -0,0 +1,2 @@',
        '+export const FLAGS = []',
        '+const DEFAULTS = []',
        '',
      ].join('\n'),
    ),
    diffItem(
      deletedPath,
      [
        `--- a/${deletedPath}`,
        `+++ b/${deletedPath}`,
        '@@ -1,3 +1,1 @@',
        ' export function keep() {}',
        '-export function legacy() {',
        '-}',
        '',
      ].join('\n'),
    ),
  ]
  const page = buildSemanticDiffPage({
    fileDiffs: buildSemanticDiffFileDiffs({
      items,
      symbolDiffEntries: [
        readEntry(SHAPES_PATH, [TOTAL]),
        readEntry(newPath, [flags, defaults]),
        readEntry(deletedPath, [legacy]),
      ],
    }),
  })
  const plan = planSymbolRowDiffs({items, page})

  expect([...plan.keys()]).toEqual([legacy, TOTAL])
  expect(rowDiffOf(plan, legacy)).toMatchObject({addedLineCount: 0, deletedLineCount: 2})
  expect(rowDiffOf(plan, TOTAL)).toMatchObject({addedLineCount: 2, deletedLineCount: 1})
})

test('a row of a file that is not a diff item has no diff', () => {
  const items = [diffItem(SHAPES_PATH, SHAPES_PATCH)]
  const page = buildSemanticDiffPage({
    fileDiffs: buildSemanticDiffFileDiffs({
      items,
      symbolDiffEntries: [readEntry(SHAPES_PATH, [TOTAL])],
    }),
  })
  const fileItem: CodeViewItem<unknown> = {
    id: SHAPES_PATH,
    type: 'file',
    file: {name: SHAPES_PATH, contents: ''},
  }

  expect(planSymbolRowDiffs({items: [fileItem], page}).size).toBe(0)
})

test('only a row with an unknown effect is open at first', () => {
  const plan = planOf({changes: SHAPES_CHANGES})

  expect(
    [...plan.values()].filter((rowDiff) => rowDiff.isOpenAtFirst).map(({change}) => change),
  ).toEqual([CIRCLE])
})

const CONSTANT_COUNT = 50

// One deleted and one added line for each of CONSTANT_COUNT constants, at the line of the same
// number.
const CONSTANTS_PATCH = [
  `--- a/${SHAPES_PATH}`,
  `+++ b/${SHAPES_PATH}`,
  `@@ -1,${CONSTANT_COUNT} +1,${CONSTANT_COUNT} @@`,
  ...Array.from({length: CONSTANT_COUNT}, (_, index) => [
    `-export const value${index + 1} = 1`,
    `+export const value${index + 1} = 2`,
  ]).flat(),
  '',
].join('\n')

function unknownConstant(startLine: number, endLine: number): SymbolChange {
  return exported({
    type: 'modified',
    kind: 'constant',
    qualifiedName: `values${startLine}`,
    oldRange: lines(startLine, endLine),
    newRange: lines(startLine, endLine),
  })
}

test('only the first short diffs with an unknown effect are open at first', () => {
  const halfOfMax = OPEN_AT_FIRST_MAX_CHANGED_LINE_COUNT / 2
  const tooLong = unknownConstant(1, halfOfMax + 1)
  const longest = unknownConstant(halfOfMax + 2, 2 * halfOfMax + 1)
  const short = Array.from({length: OPEN_AT_FIRST_MAX_ROW_COUNT}, (_, index) =>
    unknownConstant(2 * halfOfMax + 2 + index, 2 * halfOfMax + 2 + index),
  )
  const plan = planOf({changes: [tooLong, longest, ...short], diffText: CONSTANTS_PATCH})

  expect(rowDiffOf(plan, tooLong)).toMatchObject({
    addedLineCount: halfOfMax + 1,
    isOpenAtFirst: false,
  })
  expect(rowDiffOf(plan, longest)).toMatchObject({addedLineCount: halfOfMax, isOpenAtFirst: true})
  expect(short.map((change) => rowDiffOf(plan, change).isOpenAtFirst)).toEqual([
    ...Array.from({length: OPEN_AT_FIRST_MAX_ROW_COUNT - 1}, () => true),
    false,
  ])
})

test('a slice of a file diff with a cache key has a key of its own', () => {
  const plan = planOf({changes: SHAPES_CHANGES, cacheKey: 'shapes'})

  expect(sliceSymbolRowDiff(rowDiffOf(plan, CIRCLE))?.cacheKey).toBe(
    'shapes:symbol:1-8/1-9:2-4/3-5',
  )
  expect(sliceSymbolRowDiff(rowDiffOf(plan, SQUARE))?.cacheKey).toBe('shapes:symbol:/16-20')
  expect(
    sliceSymbolRowDiff(rowDiffOf(planOf({changes: [SQUARE]}), SQUARE))?.cacheKey,
  ).toBeUndefined()
})
