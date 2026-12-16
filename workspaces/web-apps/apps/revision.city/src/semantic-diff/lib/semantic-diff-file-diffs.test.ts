import {type CodeViewItem, processFile} from '@pierre/diffs'
import {expect, test} from 'vitest'

import type {SymbolDiff} from '@/symbols/lib/code-symbol'
import type {SymbolDiffEntry} from '@/symbols/state/symbol-diffs-store'
import {buildSemanticDiffFileDiffs} from './semantic-diff-file-diffs'

function diffItem(id: string, diffText: string): CodeViewItem<unknown> {
  const fileDiff = processFile(diffText)
  if (fileDiff === undefined) {
    throw new Error('The test diff text has no file diff')
  }
  return {id, type: 'diff', fileDiff}
}

const TWO_HUNKS = diffItem(
  'src/a.ts',
  [
    'diff --git a/src/a.ts b/src/a.ts',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1,2 +1,3 @@',
    ' one',
    '-two',
    '+second',
    '+third',
    '@@ -10,2 +11,1 @@',
    ' ten',
    '-eleven',
    '',
  ].join('\n'),
)

const RENAMED = diffItem(
  'src/b.ts',
  [
    'diff --git a/src/old-b.ts b/src/b.ts',
    'similarity index 90%',
    'rename from src/old-b.ts',
    'rename to src/b.ts',
    '--- a/src/old-b.ts',
    '+++ b/src/b.ts',
    '@@ -1 +1 @@',
    '-before',
    '+after',
    '',
  ].join('\n'),
)

const NOTES_FILE: CodeViewItem<unknown> = {
  id: 'notes',
  type: 'file',
  file: {name: 'notes.md', contents: ''},
}

const SYMBOL_DIFF: SymbolDiff = {
  path: 'src/a.ts',
  language: 'typescript',
  changes: [],
  summary: {added: 0, deleted: 0, modified: 0, moved: 0, renamed: 0},
}

function entry(fields: Partial<SymbolDiffEntry> & Pick<SymbolDiffEntry, 'status'>) {
  return {itemId: 'src/a.ts', name: 'src/a.ts', ...fields}
}

test('a file diff takes its path, change type and line counts from the item', () => {
  const [fileDiff] = buildSemanticDiffFileDiffs({items: [TWO_HUNKS], symbolDiffEntries: []})

  expect(fileDiff).toEqual({
    itemId: 'src/a.ts',
    path: 'src/a.ts',
    changeType: 'change',
    symbolDiffState: {status: 'pending'},
    addedLineCount: 2,
    deletedLineCount: 2,
  })
})

test('a renamed file keeps its previous path', () => {
  const [fileDiff] = buildSemanticDiffFileDiffs({items: [RENAMED], symbolDiffEntries: []})

  expect(fileDiff).toMatchObject({
    path: 'src/b.ts',
    previousPath: 'src/old-b.ts',
    changeType: 'rename-changed',
  })
})

test('an item that is not a diff gives no file diff', () => {
  expect(buildSemanticDiffFileDiffs({items: [NOTES_FILE], symbolDiffEntries: []})).toEqual([])
})

test.each([
  {status: 'pending', expected: {status: 'pending'}},
  {status: 'loading', expected: {status: 'pending'}},
  {status: 'ready', diff: SYMBOL_DIFF, expected: {status: 'read', diff: SYMBOL_DIFF}},
  {
    status: 'error',
    error: 'GitHub said no.',
    expected: {status: 'failed', message: 'GitHub said no.'},
  },
] as const)(
  'a symbol diff that is $status gives the state $expected.status',
  ({expected, ...fields}) => {
    const [fileDiff] = buildSemanticDiffFileDiffs({
      items: [TWO_HUNKS],
      symbolDiffEntries: [entry(fields)],
    })

    expect(fileDiff?.symbolDiffState).toEqual(expected)
  },
)

test('a failed symbol diff with no message still says that the read failed', () => {
  const [fileDiff] = buildSemanticDiffFileDiffs({
    items: [TWO_HUNKS],
    symbolDiffEntries: [entry({status: 'error'})],
  })

  expect(fileDiff?.symbolDiffState).toEqual({
    status: 'failed',
    message: 'The symbols of this file could not be read.',
  })
})

test('a symbol diff of another item does not change the state of this one', () => {
  const [fileDiff] = buildSemanticDiffFileDiffs({
    items: [TWO_HUNKS],
    symbolDiffEntries: [entry({itemId: 'src/other.ts', status: 'ready', diff: SYMBOL_DIFF})],
  })

  expect(fileDiff?.symbolDiffState).toEqual({status: 'pending'})
})
