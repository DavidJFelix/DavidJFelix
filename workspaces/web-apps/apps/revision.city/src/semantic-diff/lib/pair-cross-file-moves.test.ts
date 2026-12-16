import type {ChangeTypes} from '@pierre/diffs'
import {expect, test} from 'vitest'

import type {SymbolChange} from '@/symbols/lib/code-symbol'
import {diffSymbols} from '@/symbols/lib/diff-symbols'
import type {NarrativeFileDiff, NarrativeSymbolDiffState} from './narrative'
import {type CrossFileMove, pairCrossFileMoves} from './pair-cross-file-moves'

const TOTAL_FUNCTION = [
  'export function total(items, rate) {',
  '  const sum = items.reduce((subtotal, item) => subtotal + item.price, 0)',
  '  return sum * rate',
  '}',
].join('\n')

const HELPER_FUNCTION = ['function helper(left, right) {', '  return left > right', '}'].join('\n')

interface FileRevisions {
  readonly path: string
  readonly oldSource?: string
  readonly newSource?: string
}

function changeTypeOf({oldSource, newSource}: FileRevisions): ChangeTypes {
  if (oldSource === undefined) {
    return 'new'
  }
  return newSource === undefined ? 'deleted' : 'change'
}

async function readFileDiff(revisions: FileRevisions): Promise<NarrativeFileDiff> {
  const {path, oldSource = '', newSource = ''} = revisions
  const diff = await diffSymbols({path, oldSource, newSource})
  const symbolDiffState: NarrativeSymbolDiffState = {status: 'read', diff}
  return {itemId: `item-${path}`, path, changeType: changeTypeOf(revisions), symbolDiffState}
}

async function pairMoves(files: readonly FileRevisions[]): Promise<readonly CrossFileMove[]> {
  return pairCrossFileMoves({fileDiffs: await Promise.all(files.map(readFileDiff))})
}

function describeMove({deleted, added}: CrossFileMove): string {
  const from = `${deleted.fileDiff.path} ${deleted.change.kind} ${deleted.change.qualifiedName}`
  const to = `${added.fileDiff.path} ${added.change.kind} ${added.change.qualifiedName}`
  return `${from} -> ${to}`
}

function changesOf(fileDiff: NarrativeFileDiff): readonly SymbolChange[] {
  return fileDiff.symbolDiffState.status === 'read' ? fileDiff.symbolDiffState.diff.changes : []
}

interface WithChangesParams {
  readonly fileDiff: NarrativeFileDiff
  readonly changes: readonly SymbolChange[]
}

function withChanges({fileDiff, changes}: WithChangesParams): NarrativeFileDiff {
  const summary = {added: 0, deleted: 0, modified: 0, moved: 0, renamed: 0}
  const diff = {path: fileDiff.path, language: 'typescript', changes, summary}
  return {...fileDiff, changeType: 'change', symbolDiffState: {status: 'read', diff}}
}

test('pairs a function deleted from one changed file and added to another', async () => {
  const cart = await readFileDiff({
    path: 'src/cart.ts',
    oldSource: `${HELPER_FUNCTION}\n${TOTAL_FUNCTION}`,
    newSource: HELPER_FUNCTION,
  })
  const price = await readFileDiff({
    path: 'src/price.ts',
    oldSource: HELPER_FUNCTION,
    newSource: `${HELPER_FUNCTION}\n${TOTAL_FUNCTION}`,
  })

  const moves = pairCrossFileMoves({fileDiffs: [cart, price]})

  expect(moves).toEqual([
    {
      deleted: {fileDiff: cart, change: changesOf(cart)[0]},
      added: {fileDiff: price, change: changesOf(price)[0]},
    },
  ])
  expect(moves[0].deleted.change).toBe(changesOf(cart)[0])
  expect(moves[0].added.change).toBe(changesOf(price)[0])
  expect(moves[0].deleted.change).toMatchObject({type: 'deleted', name: 'total'})
  expect(moves[0].added.change).toMatchObject({type: 'added', name: 'total'})
})

test.each([
  {
    move: 'into a new file',
    from: {path: 'src/cart.ts', oldSource: `${HELPER_FUNCTION}\n${TOTAL_FUNCTION}`, newSource: ''},
    to: {path: 'src/price.ts', newSource: TOTAL_FUNCTION},
  },
  {
    move: 'out of a deleted file',
    from: {path: 'src/cart.ts', oldSource: TOTAL_FUNCTION},
    to: {path: 'src/price.ts', oldSource: HELPER_FUNCTION, newSource: TOTAL_FUNCTION},
  },
  {
    move: 'out of a deleted file into a new file',
    from: {path: 'src/cart.ts', oldSource: TOTAL_FUNCTION},
    to: {path: 'src/price.ts', newSource: TOTAL_FUNCTION},
  },
])('pairs a function that moved $move', async ({from, to}) => {
  const moves = await pairMoves([from, to])

  expect(moves.map(describeMove)).toEqual([
    'src/cart.ts function total -> src/price.ts function total',
  ])
})

test('pairs a function of 3 lines that got a new name in the other file', async () => {
  const moves = await pairMoves([
    {path: 'src/cart.ts', oldSource: HELPER_FUNCTION},
    {path: 'src/compare.ts', newSource: HELPER_FUNCTION.replace('helper', 'isAbove')},
  ])

  expect(moves.map(describeMove)).toEqual([
    'src/cart.ts function helper -> src/compare.ts function isAbove',
  ])
})

test('does not pair a one-line function that got a new name in the other file', async () => {
  const oneLineTotal = 'export function total(items, rate) { return items.length * rate }'

  const moves = await pairMoves([
    {path: 'src/cart.ts', oldSource: oneLineTotal},
    {path: 'src/price.ts', newSource: oneLineTotal.replace('total', 'sumPrices')},
  ])

  expect(moves).toEqual([])
})

test('pairs a one-line constant with the same name and value', async () => {
  const timeout = 'export const TIMEOUT_MS = 300'

  const moves = await pairMoves([
    {path: 'src/cart.ts', oldSource: timeout},
    {path: 'src/config.ts', oldSource: '', newSource: timeout},
  ])

  expect(moves.map(describeMove)).toEqual([
    'src/cart.ts constant TIMEOUT_MS -> src/config.ts constant TIMEOUT_MS',
  ])
})

test('does not pair a function with one token changed', async () => {
  const moves = await pairMoves([
    {path: 'src/cart.ts', oldSource: TOTAL_FUNCTION},
    {path: 'src/price.ts', newSource: TOTAL_FUNCTION.replace('item.price', 'item.cost')},
  ])

  expect(moves).toEqual([])
})

test('pairs a class that moved with its methods, and not each method', async () => {
  const cartClass = [
    'export class Cart {',
    '  add(item) {',
    '    this.items.push(item)',
    '  }',
    '',
    '  remove(item) {',
    '    this.items = this.items.filter((other) => other !== item)',
    '  }',
    '}',
  ].join('\n')

  const moves = await pairMoves([
    {path: 'src/cart.ts', oldSource: cartClass},
    {path: 'src/model/cart.ts', newSource: cartClass},
  ])

  expect(moves.map(describeMove)).toEqual([
    'src/cart.ts class Cart -> src/model/cart.ts class Cart',
  ])
})

function twinFunction(name: string): string {
  return TOTAL_FUNCTION.replace('total', name)
}

test('pairs the same names when two deleted and two added changes have one hash', async () => {
  const moves = await pairMoves([
    {path: 'src/cart.ts', oldSource: `${twinFunction('first')}\n${twinFunction('second')}`},
    {path: 'src/price.ts', newSource: `${twinFunction('second')}\n${twinFunction('first')}`},
  ])

  expect(moves.map(describeMove)).toEqual([
    'src/cart.ts function second -> src/price.ts function second',
    'src/cart.ts function first -> src/price.ts function first',
  ])
})

test('does not guess when two deleted and two added changes have one hash and four names', async () => {
  const moves = await pairMoves([
    {path: 'src/cart.ts', oldSource: `${twinFunction('first')}\n${twinFunction('second')}`},
    {path: 'src/price.ts', newSource: `${twinFunction('third')}\n${twinFunction('fourth')}`},
  ])

  expect(moves).toEqual([])
})

test('pairs the last deleted and added change of a hash after the same names pair', async () => {
  const moves = await pairMoves([
    {path: 'src/cart.ts', oldSource: `${twinFunction('first')}\n${twinFunction('second')}`},
    {path: 'src/price.ts', newSource: `${twinFunction('first')}\n${twinFunction('third')}`},
  ])

  expect(moves.map(describeMove)).toEqual([
    'src/cart.ts function first -> src/price.ts function first',
    'src/cart.ts function second -> src/price.ts function third',
  ])
})

test('does not pair the same name when one side has it twice', async () => {
  const moves = await pairMoves([
    {path: 'src/cart.ts', oldSource: TOTAL_FUNCTION},
    {path: 'src/price.ts', newSource: TOTAL_FUNCTION},
    {path: 'src/tax.ts', newSource: TOTAL_FUNCTION},
  ])

  expect(moves).toEqual([])
})

test('lists the moves in the order of the files and changes of the added side', async () => {
  const moves = await pairMoves([
    {path: 'src/cart.ts', oldSource: `${TOTAL_FUNCTION}\n${HELPER_FUNCTION}`},
    {path: 'src/compare.ts', newSource: HELPER_FUNCTION},
    {path: 'src/price.ts', newSource: TOTAL_FUNCTION},
  ])

  expect(moves.map(describeMove)).toEqual([
    'src/cart.ts function helper -> src/compare.ts function helper',
    'src/cart.ts function total -> src/price.ts function total',
  ])
})

test('does not pair a deleted and an added change with one hash in the same file', async () => {
  const cart = await readFileDiff({path: 'src/cart.ts', oldSource: TOTAL_FUNCTION})
  const price = await readFileDiff({path: 'src/price.ts', newSource: TOTAL_FUNCTION})
  const [deletedTotal] = changesOf(cart)
  const [addedTotal] = changesOf(price)

  const moves = pairCrossFileMoves({
    fileDiffs: [withChanges({fileDiff: cart, changes: [deletedTotal, addedTotal]})],
  })

  expect(addedTotal.bodyHash).toBe(deletedTotal.bodyHash)
  expect(moves).toEqual([])
})

test('reads no candidates from a pending or a failed file diff', async () => {
  const cart = await readFileDiff({path: 'src/cart.ts', oldSource: TOTAL_FUNCTION})
  const price = await readFileDiff({path: 'src/price.ts', newSource: TOTAL_FUNCTION})
  const pending: NarrativeFileDiff = {...price, symbolDiffState: {status: 'pending'}}
  const failed: NarrativeFileDiff = {
    ...price,
    symbolDiffState: {status: 'failed', message: 'Could not read src/price.ts.'},
  }

  expect(pairCrossFileMoves({fileDiffs: [cart, pending]})).toEqual([])
  expect(pairCrossFileMoves({fileDiffs: [failed, cart]})).toEqual([])
  expect(pairCrossFileMoves({fileDiffs: [cart, price]})).toHaveLength(1)
})

// The page must not say "the same code" for such a pair, because the move can change what the
// function does.
test('pairs a Python function with a line at another indentation, because the body hash does not see indentation', async () => {
  const pythonTotal = [
    'def total(items, rate):',
    '    value = 0',
    '    for item in items:',
    '        value += item.price',
    '    return value * rate',
  ].join('\n')
  const returnInLoop = pythonTotal.replace('    return', '        return')

  const moves = await pairMoves([
    {path: 'cart.py', oldSource: pythonTotal},
    {path: 'price.py', newSource: returnInLoop},
  ])

  expect(moves.map(describeMove)).toEqual(['cart.py function total -> price.py function total'])
})
