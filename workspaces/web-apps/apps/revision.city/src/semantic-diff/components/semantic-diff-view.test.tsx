import '@testing-library/jest-dom/vitest'
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {expect, onTestFinished, test, vi} from 'vitest'

import type {SymbolSelection} from '@/symbols/components/symbol-changes-list'
import type {SymbolDiffEntry} from '@/symbols/components/use-symbol-diffs'
import {SemanticDiffView} from './semantic-diff-view'

const ENTRY: SymbolDiffEntry = {
  itemId: 'item-1',
  name: 'src/widget.ts',
  status: 'ready',
  diff: {
    path: 'src/widget.ts',
    language: 'typescript',
    changes: [
      {
        type: 'modified',
        kind: 'method',
        name: 'render',
        qualifiedName: 'Widget.render',
        oldRange: {startLine: 10, endLine: 14},
        newRange: {startLine: 12, endLine: 16},
      },
    ],
    summary: {added: 0, deleted: 0, modified: 1, moved: 0, renamed: 0},
  },
}

const SYMBOL_DIFFS = {entries: [ENTRY], retry: () => {}}

function renderView() {
  const onSelectItem = vi.fn<(itemId: string) => void>()
  const onSelectSymbol = vi.fn<(selection: SymbolSelection) => void>()
  render(
    <SemanticDiffView
      canReadSymbols
      onSelectItem={onSelectItem}
      onSelectSymbol={onSelectSymbol}
      symbolDiffs={SYMBOL_DIFFS}
    />,
  )
  onTestFinished(cleanup)
  return {onSelectItem, onSelectSymbol}
}

test('a click on a symbol row selects the symbol where it now starts', () => {
  const {onSelectItem, onSelectSymbol} = renderView()

  fireEvent.click(screen.getByRole('button', {name: /Widget\.render/}))

  expect(onSelectSymbol).toHaveBeenCalledWith({itemId: 'item-1', lineNumber: 12, side: 'additions'})
  expect(onSelectItem).not.toHaveBeenCalled()
})

test('a click on a file name selects the file', () => {
  const {onSelectItem, onSelectSymbol} = renderView()

  fireEvent.click(screen.getByRole('button', {name: 'src/widget.ts'}))

  expect(onSelectItem).toHaveBeenCalledWith('item-1')
  expect(onSelectSymbol).not.toHaveBeenCalled()
})
