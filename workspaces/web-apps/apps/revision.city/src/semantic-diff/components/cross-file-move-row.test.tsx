import '@testing-library/jest-dom/vitest'
import {fireEvent, render, screen, within} from '@testing-library/react'
import type {ComponentProps} from 'react'
import {expect, test, vi} from 'vitest'

import {
  buildSemanticDiffPage,
  type SemanticDiffFileDiff,
} from '@/semantic-diff/lib/semantic-diff-page'
import type {SymbolSelection} from '@/symbols/components/symbol-changes-list'
import {diffSymbols} from '@/symbols/lib/diff-symbols'
import {SemanticDiffPageView} from './semantic-diff-page'

const SUM_FUNCTION = ['function sum(a, b) {', '  return a + b', '}'].join('\n')

const TOTAL_FUNCTION = [
  'function total(items, rate) {',
  '  const sum = items.reduce((subtotal, item) => subtotal + item.price, 0)',
  '  return sum * rate',
  '}',
].join('\n')

const OLD_PATH = 'src/cart.ts'

const NEW_PATH = 'src/price.ts'

interface RenderMoveParams {
  moved: string
  movedTo?: string
}

// Both files keep `sum` on lines 1 to 3, so the moved function starts on line 4 on each side.
async function renderMove({moved, movedTo = moved}: RenderMoveParams) {
  const files = [
    {path: OLD_PATH, oldSource: `${SUM_FUNCTION}\n${moved}`, newSource: SUM_FUNCTION},
    {path: NEW_PATH, oldSource: SUM_FUNCTION, newSource: `${SUM_FUNCTION}\n${movedTo}`},
  ]
  const fileDiffs = await Promise.all(
    files.map(async (file): Promise<SemanticDiffFileDiff> => ({
      itemId: file.path,
      path: file.path,
      changeType: 'change',
      symbolDiffState: {status: 'read', diff: await diffSymbols(file)},
      addedLineCount: 4,
      deletedLineCount: 4,
    })),
  )
  const onSelectItem = vi.fn<(itemId: string) => void>()
  const onSelectSymbol = vi.fn<(selection: SymbolSelection) => void>()
  const props: ComponentProps<typeof SemanticDiffPageView> = {
    onRetry: vi.fn<() => void>(),
    onSelectItem,
    onSelectSymbol,
    page: buildSemanticDiffPage({fileDiffs}),
  }
  render(<SemanticDiffPageView {...props} />)
  return {onSelectItem, onSelectSymbol}
}

function rowOf(name: string): HTMLElement {
  // Nested list items come later in document order, so the last match is the innermost row.
  const row = screen
    .getAllByRole('listitem')
    .findLast((item) => within(item).queryByRole('button', {name}) !== null)
  if (row === undefined) {
    throw new Error(`No row for ${name}`)
  }
  return row
}

test.each([
  {
    case: 'an exported function',
    moved: `export ${TOTAL_FUNCTION}`,
    group: 'Unknown',
    effectCounts: ['Breaking0', 'Unknown1', 'Additive0', 'Compatible0'],
    text: 'Code that imports it from the old file must change, unless that file still exports it. Nothing in it changed apart from white space and comments.',
  },
  {
    case: 'a function that is now exported',
    moved: TOTAL_FUNCTION,
    movedTo: `export ${TOTAL_FUNCTION}`,
    group: 'Additive',
    effectCounts: ['Breaking0', 'Unknown0', 'Additive1', 'Compatible0'],
    text: 'It is now exported. No other file could name it before. Nothing in it changed apart from white space and comments.',
  },
])(
  '$case that moved to another file is one $group row',
  async ({moved, movedTo, group, effectCounts, text}) => {
    await renderMove({moved, movedTo})

    const row = rowOf('total fn')
    expect(screen.getByRole('list', {name: new RegExp(`^${group}`)})).toContainElement(row)
    expect(within(row).getByText(group)).toBeInTheDocument()
    expect(within(row).getByRole('button', {name: `total in ${OLD_PATH}`})).toBeInTheDocument()
    expect(within(row).getByText(NEW_PATH)).toBeInTheDocument()
    expect(within(row).getByText(text)).toBeInTheDocument()
    expect(within(row).getByText('function total(items, rate)')).toBeInTheDocument()
    const effectList = screen.getByRole('list', {name: 'Public surface changes by effect'})
    const counts = within(effectList)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
    expect(counts).toEqual(effectCounts)
    expect(screen.queryByRole('region', {name: 'Moves and renames'})).not.toBeInTheDocument()
    expect(screen.queryByRole('region', {name: 'Inside files'})).not.toBeInTheDocument()
  },
)

test('a function that is not exported and moved to another file is a moved row', async () => {
  await renderMove({moved: TOTAL_FUNCTION})

  const part = within(screen.getByRole('region', {name: 'Moves and renames'}))
  expect(part.getByRole('button', {name: 'total fn'})).toBeInTheDocument()
  const row = within(rowOf('total fn'))
  expect(row.getByText('moved')).toBeInTheDocument()
  expect(
    row.getByText('Nothing in it changed apart from white space and comments.'),
  ).toBeInTheDocument()
  expect(screen.getByText('No exported symbol changed.')).toBeInTheDocument()
  expect(screen.queryByRole('region', {name: 'Inside files'})).not.toBeInTheDocument()
})

test('a function that moved with a new name shows the old and the new name', async () => {
  await renderMove({
    moved: `export ${TOTAL_FUNCTION}`,
    movedTo: `export ${TOTAL_FUNCTION.replace('total', 'grandTotal')}`,
  })

  const row = within(rowOf('total to grandTotal fn'))
  expect(
    row.getByText(
      'Code that imports it from the old file must change, unless that file still exports it. Nothing in it changed apart from the name, white space and comments.',
    ),
  ).toBeInTheDocument()
  expect(row.getByText('function grandTotal(items, rate)')).toBeInTheDocument()
})

test('the name opens the symbol in the new file, and the old path opens it in the old file', async () => {
  const {onSelectItem, onSelectSymbol} = await renderMove({moved: `export ${TOTAL_FUNCTION}`})

  fireEvent.click(screen.getByRole('button', {name: 'total fn'}))
  fireEvent.click(screen.getByRole('button', {name: `total in ${OLD_PATH}`}))

  expect(onSelectSymbol.mock.calls).toEqual([
    [{itemId: NEW_PATH, lineNumber: 4, side: 'additions'}],
    [{itemId: OLD_PATH, lineNumber: 4, side: 'deletions'}],
  ])
  expect(onSelectItem).not.toHaveBeenCalled()
})
