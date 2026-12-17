import '@testing-library/jest-dom/vitest'
import {type ChangeTypes, type CodeViewItem, processFile} from '@pierre/diffs'
import {cleanup, fireEvent, render, screen, within} from '@testing-library/react'
import type {ComponentProps} from 'react'
import {expect, onTestFinished, test, vi} from 'vitest'

import type {SymbolSelection} from '@/symbols/components/symbol-changes-list'
import type {SymbolDiffEntry} from '@/symbols/components/use-symbol-diffs'
import type {SymbolChange, SymbolDiff} from '@/symbols/lib/code-symbol'
import {diffSymbols} from '@/symbols/lib/diff-symbols'
import {SemanticDiffView} from './semantic-diff-view'

const HEADER_LINES: Readonly<Record<ChangeTypes, (path: string) => string[]>> = {
  change: (path) => [`--- a/${path}`, `+++ b/${path}`],
  new: (path) => ['new file mode 100644', '--- /dev/null', `+++ b/${path}`],
  deleted: (path) => ['deleted file mode 100644', `--- a/${path}`, '+++ /dev/null'],
  'rename-pure': () => [],
  'rename-changed': () => [],
}

interface DiffItemParams {
  path: string
  type?: ChangeTypes
  addedLineCount?: number
  deletedLineCount?: number
}

function diffItem({
  path,
  type = 'change',
  addedLineCount = 1,
  deletedLineCount = 1,
}: DiffItemParams): CodeViewItem<unknown> {
  const hunk = [
    `@@ -1,${deletedLineCount} +1,${addedLineCount} @@`,
    ...Array.from({length: deletedLineCount}, () => '-before'),
    ...Array.from({length: addedLineCount}, () => '+after'),
  ]
  const text = [`diff --git a/${path} b/${path}`, ...HEADER_LINES[type](path), ...hunk, ''].join(
    '\n',
  )
  const fileDiff = processFile(text)
  if (fileDiff === undefined) {
    throw new Error('The test diff text has no file diff')
  }
  return {id: path, type: 'diff', fileDiff}
}

function pureRenameItem(previousPath: string, path: string): CodeViewItem<unknown> {
  const text = [
    `diff --git a/${previousPath} b/${path}`,
    'similarity index 100%',
    `rename from ${previousPath}`,
    `rename to ${path}`,
    '',
  ].join('\n')
  const fileDiff = processFile(text)
  if (fileDiff === undefined) {
    throw new Error('The test diff text has no file diff')
  }
  return {id: path, type: 'diff', fileDiff}
}

function readEntry(
  path: string,
  changes: readonly SymbolChange[],
  fields: Partial<SymbolDiff> = {},
): SymbolDiffEntry {
  const summary = {added: 0, deleted: 0, modified: 0, moved: 0, renamed: 0}
  return {
    itemId: path,
    name: path,
    status: 'ready',
    diff: {path, language: 'typescript', changes, summary, ...fields},
  }
}

function exported(change: Omit<SymbolChange, 'kind' | 'name'> & Partial<SymbolChange>) {
  return {kind: 'function', name: change.qualifiedName, isExported: true, ...change} as const
}

const lines = (startLine: number, endLine: number) => ({startLine, endLine})

const CODE_PATH = 'src/session.ts'

const PUBLIC_CHANGES: readonly SymbolChange[] = [
  exported({type: 'added', qualifiedName: 'openSession', newRange: lines(1, 3)}),
  exported({
    type: 'deleted',
    qualifiedName: 'parseCookies',
    oldRange: lines(20, 30),
    oldDeclaration: 'export function parseCookies(header: string)',
  }),
  exported({
    type: 'renamed',
    qualifiedName: 'welcome',
    previousQualifiedName: 'greet',
    newRange: lines(40, 42),
    bodyChanged: true,
  }),
  exported({
    type: 'moved',
    kind: 'method',
    qualifiedName: 'Store.load',
    previousQualifiedName: 'Cache.load',
    newRange: lines(50, 52),
  }),
  exported({
    type: 'modified',
    qualifiedName: 'readSession',
    newRange: lines(60, 64),
    oldDeclaration: 'export function readSession(request: Request)',
    newDeclaration: 'export function readSession(request: Request)',
  }),
  exported({
    type: 'modified',
    qualifiedName: 'fetchUser',
    newRange: lines(70, 74),
    oldDeclaration: 'export function fetchUser(token: string)',
    newDeclaration: 'export function fetchUser(token: string, signal: AbortSignal)',
  }),
  exported({
    type: 'modified',
    kind: 'class',
    qualifiedName: 'SessionStore',
    newRange: lines(80, 90),
  }),
]

const NEW_FILE_PATH = 'src/flags.ts'

const DELETED_FILE_PATH = 'src/legacy.ts'

interface RenderViewParams {
  canReadSymbols?: boolean
  entries?: readonly SymbolDiffEntry[]
  isDiffStreaming?: boolean
  items?: readonly CodeViewItem<unknown>[]
}

const NO_ENTRIES: readonly SymbolDiffEntry[] = []

const NO_ITEMS: readonly CodeViewItem<unknown>[] = []

function renderView({
  canReadSymbols = true,
  entries = NO_ENTRIES,
  isDiffStreaming = false,
  items = NO_ITEMS,
}: RenderViewParams) {
  const onSelectItem = vi.fn<(itemId: string) => void>()
  const onSelectSymbol = vi.fn<(selection: SymbolSelection) => void>()
  const retry = vi.fn<() => void>()
  const props: ComponentProps<typeof SemanticDiffView> = {
    canReadSymbols,
    isDiffStreaming,
    items,
    onSelectItem,
    onSelectSymbol,
    symbolDiffs: {entries, retry},
  }
  render(<SemanticDiffView {...props} />)
  onTestFinished(cleanup)
  return {onSelectItem, onSelectSymbol, retry}
}

function renderPublicSurface() {
  return renderView({
    items: [
      diffItem({path: CODE_PATH, addedLineCount: 3, deletedLineCount: 2}),
      diffItem({path: NEW_FILE_PATH, type: 'new', deletedLineCount: 0}),
      diffItem({path: DELETED_FILE_PATH, type: 'deleted', addedLineCount: 0}),
    ],
    entries: [
      readEntry(CODE_PATH, PUBLIC_CHANGES),
      readEntry(NEW_FILE_PATH, [
        exported({type: 'added', qualifiedName: 'FLAGS', newRange: lines(1, 1)}),
        exported({type: 'added', qualifiedName: 'isFlagOn', newRange: lines(2, 4)}),
      ]),
      readEntry(DELETED_FILE_PATH, [
        exported({type: 'deleted', qualifiedName: 'legacyLogin', oldRange: lines(1, 9)}),
      ]),
    ],
  })
}

function rowOf(name: string | RegExp): HTMLElement {
  const row = screen.getByRole('button', {name}).closest('li')
  if (row === null) {
    throw new Error(`No row for ${name}`)
  }
  return row
}

test('the lead counts the files, the public surface by effect, and the changed lines', () => {
  renderPublicSurface()

  expect(
    screen.getByText('This diff changes 3 files. It has 9 changes to the public surface.'),
  ).toBeInTheDocument()
  const effectCounts = screen.getByRole('list', {name: 'Public surface changes by effect'})
  expect(
    within(effectCounts)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['Breaking3', 'Unknown3', 'Additive2', 'Compatible1'])
  expect(screen.getByText('7 changed lines: 7 in code.')).toBeInTheDocument()
})

test.each([
  {name: /^openSession/, effect: 'Additive', text: 'The symbol is new.'},
  {
    name: /^parseCookies/,
    effect: 'Breaking',
    text: 'The symbol was removed, so code that names it stops working.',
  },
  {
    name: /^welcome/,
    effect: 'Breaking',
    text: 'Renamed from greet, so code that uses the old name must change. Its code changed too.',
  },
  {
    name: /^Store\.load/,
    effect: 'Unknown',
    text: 'Moved from Cache.load to another parent. No rule knows the effect on callers.',
  },
  {
    name: /^readSession/,
    effect: 'Compatible',
    text: 'The declaration is the same, so callers do not need to change.',
  },
  {
    name: /^fetchUser/,
    effect: 'Unknown',
    text: 'The declaration changed. No rule knows whether callers must change.',
  },
  {
    name: /^SessionStore/,
    effect: 'Unknown',
    text: 'The code changed. For this kind of symbol, the declaration does not tell the effect.',
  },
  {
    name: NEW_FILE_PATH,
    effect: 'Additive',
    text: 'The file is new, and it exports FLAGS and isFlagOn.',
  },
  {
    name: DELETED_FILE_PATH,
    effect: 'Breaking',
    text: 'The file was deleted, and its exports went with it: legacyLogin.',
  },
])('the public surface row of $name says its effect and why', ({name, effect, text}) => {
  renderPublicSurface()

  const row = rowOf(name)
  expect(row.closest('ul')).toHaveAccessibleName(new RegExp(`^${effect}`))
  expect(within(row).getByText(effect)).toBeInTheDocument()
  expect(within(row).getByText((_, element) => element?.textContent === text)).toBeInTheDocument()
})

interface FileRevisions {
  path: string
  oldSource?: string
  newSource?: string
}

async function diffRevisions({path, oldSource, newSource}: FileRevisions) {
  const diff = await diffSymbols({path, oldSource: oldSource ?? '', newSource: newSource ?? ''})
  const entry: SymbolDiffEntry = {itemId: path, name: path, status: 'ready', diff}
  if (oldSource === undefined) {
    return {item: diffItem({path, type: 'new'}), entry}
  }
  return {item: diffItem({path, type: newSource === undefined ? 'deleted' : 'change'}), entry}
}

async function renderRevisions(files: readonly FileRevisions[]) {
  const diffs = await Promise.all(files.map(diffRevisions))
  return renderView({
    items: diffs.map(({item}) => item),
    entries: diffs.map(({entry}) => entry),
  })
}

const SUM_FUNCTION = ['function sum(a, b) {', '  return a + b', '}'].join('\n')

const RUN_METHOD = ['  run(x) {', '    return x * 2 + 1', '  }'].join('\n')

function goLoader(name: string): string {
  return ['package loader', `func ${name}(path string) error {`, '\treturn nil', '}'].join('\n')
}

const EXPORT_CHANGES: readonly FileRevisions[] = [
  {path: 'src/sum.ts', oldSource: `export ${SUM_FUNCTION}`, newSource: SUM_FUNCTION},
  {path: 'src/total.ts', oldSource: SUM_FUNCTION, newSource: `export ${SUM_FUNCTION}`},
  {path: 'loader.go', oldSource: goLoader('load'), newSource: goLoader('Load')},
  {
    path: 'loader.py',
    oldSource: ['def load(path):', '    return path'].join('\n'),
    newSource: ['def _load(path):', '    return path'].join('\n'),
  },
  {
    path: 'src/runner.ts',
    oldSource: ['export class A {', RUN_METHOD, '}', 'class B {}'].join('\n'),
    newSource: ['export class A {}', 'class B {', RUN_METHOD, '}'].join('\n'),
  },
]

test.each([
  {
    name: 'sum fn src/sum.ts',
    effect: 'Breaking',
    text: 'The symbol is no longer exported, so code in another file that names it stops working.',
    declaration: 'function sum(a, b)',
  },
  {
    name: 'sum fn src/total.ts',
    effect: 'Additive',
    text: 'The symbol is now exported. No other file could name it before.',
    declaration: 'function sum(a, b)',
  },
  {
    name: /^Load/,
    effect: 'Additive',
    text: 'Renamed from load and now exported. No other file could name load before.',
    declaration: 'func Load(path string) error',
  },
  {
    name: /^_load/,
    effect: 'Breaking',
    text: 'Renamed from load and no longer exported, so code in another file that names load stops working.',
    declaration: 'def _load(path)',
  },
  {
    name: /^B\.run/,
    effect: 'Breaking',
    text: 'Moved from A.run and no longer exported, so code in another file that names A.run stops working.',
    declaration: 'run(x)',
  },
])(
  'the row of $name says that it gained or lost its export, with one declaration',
  async ({name, effect, text, declaration}) => {
    await renderRevisions(EXPORT_CHANGES)

    const row = within(rowOf(name))
    expect(rowOf(name).closest('ul')).toHaveAccessibleName(new RegExp(`^${effect}`))
    expect(row.getByText((_, element) => element?.textContent === text)).toBeInTheDocument()
    expect(row.getByText(declaration)).toBeInTheDocument()
    expect(row.queryByText('Before')).not.toBeInTheDocument()
  },
)

test('the lead counts a gained or lost export by its own effect, not as compatible', async () => {
  await renderRevisions(EXPORT_CHANGES)

  const effectCounts = screen.getByRole('list', {name: 'Public surface changes by effect'})
  expect(
    within(effectCounts)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['Breaking3', 'Unknown0', 'Additive2', 'Compatible0'])
})

test('a row shows the declaration, and a changed declaration shows both', () => {
  renderPublicSurface()

  expect(
    within(rowOf(/^parseCookies/)).getByText('export function parseCookies(header: string)'),
  ).toBeInTheDocument()
  const changedRow = within(rowOf(/^fetchUser/))
  expect(changedRow.getByText('Before').nextElementSibling).toHaveTextContent(
    'export function fetchUser(token: string)',
  )
  expect(changedRow.getByText('After').nextElementSibling).toHaveTextContent(
    'export function fetchUser(token: string, signal: AbortSignal)',
  )
})

test('a click on a symbol row selects the symbol where it now starts', () => {
  const {onSelectItem, onSelectSymbol} = renderPublicSurface()

  fireEvent.click(screen.getByRole('button', {name: /^readSession/}))

  expect(onSelectSymbol).toHaveBeenCalledWith({
    itemId: CODE_PATH,
    lineNumber: 60,
    side: 'additions',
  })
  expect(onSelectItem).not.toHaveBeenCalled()
})

test('a click on a removed symbol selects the line where it was', () => {
  const {onSelectSymbol} = renderPublicSurface()

  fireEvent.click(screen.getByRole('button', {name: /^parseCookies/}))

  expect(onSelectSymbol).toHaveBeenCalledWith({
    itemId: CODE_PATH,
    lineNumber: 20,
    side: 'deletions',
  })
})

test('a click on a file row or on a symbol with no line selects the file', () => {
  const {onSelectItem, onSelectSymbol} = renderView({
    items: [diffItem({path: CODE_PATH}), diffItem({path: DELETED_FILE_PATH, type: 'deleted'})],
    entries: [
      readEntry(CODE_PATH, [exported({type: 'modified', qualifiedName: 'readSession'})]),
      readEntry(DELETED_FILE_PATH, [exported({type: 'deleted', qualifiedName: 'legacyLogin'})]),
    ],
  })

  fireEvent.click(screen.getByRole('button', {name: /^readSession/}))
  fireEvent.click(screen.getByRole('button', {name: DELETED_FILE_PATH}))

  expect(onSelectItem.mock.calls).toEqual([[CODE_PATH], [DELETED_FILE_PATH]])
  expect(onSelectSymbol).not.toHaveBeenCalled()
})

test('a group of more than 8 additive rows is closed at first and opens', async () => {
  const changes = Array.from({length: 9}, (_, index) =>
    exported({type: 'added', qualifiedName: `name${index}`, newRange: lines(index + 1, index + 1)}),
  )
  renderView({items: [diffItem({path: CODE_PATH})], entries: [readEntry(CODE_PATH, changes)]})
  expect(screen.queryByRole('button', {name: /^name0/})).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', {name: 'Show 9 additive changes'}))

  expect(await screen.findByRole('button', {name: /^name0/})).toBeVisible()
  expect(screen.getByRole('button', {name: 'Hide the additive changes'})).toBeInTheDocument()
})

test('a breaking group stays open with more than 8 rows', () => {
  const changes = Array.from({length: 9}, (_, index) =>
    exported({
      type: 'deleted',
      qualifiedName: `name${index}`,
      oldRange: lines(index + 1, index + 1),
    }),
  )
  renderView({items: [diffItem({path: CODE_PATH})], entries: [readEntry(CODE_PATH, changes)]})

  expect(screen.getByRole('button', {name: /^name8/})).toBeVisible()
})

test('moves and renames show the old and the new name or path', () => {
  const {onSelectSymbol} = renderView({
    items: [diffItem({path: CODE_PATH}), pureRenameItem('src/cookie.ts', 'src/cookies.ts')],
    entries: [
      readEntry(CODE_PATH, [
        {
          type: 'renamed',
          kind: 'function',
          name: 'toAuthHeader',
          qualifiedName: 'toAuthHeader',
          previousQualifiedName: 'toHeader',
          newRange: lines(5, 8),
          isExported: false,
        },
        {
          type: 'moved',
          kind: 'method',
          name: 'load',
          qualifiedName: 'Store.load',
          previousQualifiedName: 'Cache.load',
          oldRange: lines(10, 12),
          newRange: lines(30, 32),
          isExported: false,
        },
        {
          type: 'moved',
          kind: 'method',
          name: 'save',
          qualifiedName: 'Store.save',
          previousQualifiedName: 'Cache.save',
          isExported: false,
        },
      ]),
      readEntry('src/cookies.ts', []),
    ],
  })
  const part = within(screen.getByRole('region', {name: 'Moves and renames'}))

  expect(
    part.getByRole('button', {name: 'toHeader to toAuthHeader fn src/session.ts'}),
  ).toBeInTheDocument()
  expect(part.getByText('Only the name changed.')).toBeInTheDocument()
  expect(
    part.getByText('It moved from line 10 to line 30, and its code is the same.'),
  ).toBeInTheDocument()
  expect(part.getByText('Its code is the same.')).toBeInTheDocument()
  expect(part.getByRole('button', {name: 'src/cookie.ts to src/cookies.ts'})).toBeInTheDocument()
  expect(part.getByText('The content of the file is the same.')).toBeInTheDocument()

  fireEvent.click(part.getByRole('button', {name: /^toHeader/}))
  expect(onSelectSymbol).toHaveBeenCalledWith({itemId: CODE_PATH, lineNumber: 5, side: 'additions'})
})

test('inside files splits changes no other file sees from changes in a language with no export rule', () => {
  renderView({
    items: [
      diffItem({path: CODE_PATH}),
      diffItem({path: 'lib/helpers.php'}),
      diffItem({path: NEW_FILE_PATH, type: 'new'}),
    ],
    entries: [
      readEntry(CODE_PATH, [
        {
          type: 'added',
          kind: 'class',
          name: 'RetryPolicy',
          qualifiedName: 'RetryPolicy',
          newRange: lines(1, 20),
          isExported: false,
        },
        {
          type: 'added',
          kind: 'method',
          name: 'next',
          qualifiedName: 'RetryPolicy.next',
          newRange: lines(2, 5),
          isExported: false,
        },
        {
          type: 'renamed',
          kind: 'function',
          name: 'hashToken',
          qualifiedName: 'hashToken',
          previousQualifiedName: 'hash',
          bodyChanged: true,
          newRange: lines(30, 34),
          isExported: false,
        },
      ]),
      readEntry(
        'lib/helpers.php',
        [{type: 'modified', kind: 'function', name: 'slug', qualifiedName: 'slug'}],
        {language: 'php'},
      ),
      readEntry(NEW_FILE_PATH, [
        {type: 'added', kind: 'constant', name: 'A', qualifiedName: 'A', isExported: false},
        {type: 'added', kind: 'constant', name: 'B', qualifiedName: 'B', isExported: false},
      ]),
    ],
  })
  const hiddenList = screen.getByRole('list', {name: /^Not visible to other files/})
  const unmarkedList = screen.getByRole('list', {name: /^No export rule for this language yet/})

  expect(within(hiddenList).getByText('1 symbol inside it is new too.')).toBeInTheDocument()
  expect(
    within(hiddenList).getByText(
      (_, element) => element?.textContent === 'Renamed from hash, and its code changed.',
    ),
  ).toBeInTheDocument()
  expect(
    within(hiddenList).getByText('It has 2 symbols that no other file can name.'),
  ).toBeInTheDocument()
  expect(within(unmarkedList).getByRole('button', {name: /^slug/})).toBeInTheDocument()
  expect(
    screen.getByText('No change to a symbol that is known to be exported.'),
  ).toBeInTheDocument()
})

test('a new or deleted file in a language with no export rule makes no claim about other files', async () => {
  const phpFunctions = ['<?php', 'function slug($text) {', '  return $text;', '}']
  await renderRevisions([
    {path: 'lib/slug.php', newSource: [...phpFunctions, 'function title($text) {}'].join('\n')},
    {path: 'lib/legacy.php', oldSource: ['<?php', 'function trim_all($text) {}'].join('\n')},
  ])
  const unmarkedList = screen.getByRole('list', {name: /^No export rule for this language yet/})

  expect(within(rowOf('lib/slug.php')).getByText('It has 2 symbols.')).toBeInTheDocument()
  expect(within(rowOf('lib/legacy.php')).getByText('It had 1 symbol.')).toBeInTheDocument()
  expect(unmarkedList).toContainElement(rowOf('lib/slug.php'))
  expect(unmarkedList).toContainElement(rowOf('lib/legacy.php'))
  expect(screen.queryByText(/no other file/)).not.toBeInTheDocument()
  expect(screen.queryByRole('list', {name: /^Not visible to other files/})).not.toBeInTheDocument()
  expect(
    screen.getByText('No change to a symbol that is known to be exported.'),
  ).toBeInTheDocument()
})

test('a deleted file with private symbols says that no other file could name them', () => {
  renderView({
    items: [diffItem({path: DELETED_FILE_PATH, type: 'deleted'})],
    entries: [
      readEntry(DELETED_FILE_PATH, [
        {type: 'deleted', kind: 'function', name: 'sign', qualifiedName: 'sign', isExported: false},
      ]),
    ],
  })

  expect(screen.getByText('It had 1 symbol that no other file could name.')).toBeInTheDocument()
  expect(screen.getByText('No exported symbol changed.')).toBeInTheDocument()
})

test('tests, docs and config list their files with the changed lines', () => {
  const {onSelectItem} = renderView({
    items: [
      diffItem({path: 'src/session.test.ts', addedLineCount: 4, deletedLineCount: 0}),
      diffItem({path: 'README.md', addedLineCount: 2, deletedLineCount: 1}),
      diffItem({path: 'package.json', addedLineCount: 0, deletedLineCount: 1}),
    ],
  })
  const part = within(screen.getByRole('region', {name: 'Tests, docs and config'}))

  expect(
    within(part.getByRole('list', {name: /^Tests/})).getByRole('button', {
      name: 'src/session.test.ts 4 added and 0 deleted lines',
    }),
  ).toHaveTextContent('src/session.test.ts +4')
  expect(part.getByText('4 changed lines')).toBeInTheDocument()
  expect(part.getByText('3 changed lines')).toBeInTheDocument()
  expect(part.getByText('1 changed line')).toBeInTheDocument()
  expect(
    part.getByRole('button', {name: 'package.json 0 added and 1 deleted lines'}),
  ).toHaveTextContent('package.json −1')
  expect(
    screen.getByText('8 changed lines: 4 in tests, 3 in docs, and 1 in config.'),
  ).toBeInTheDocument()

  fireEvent.click(part.getByRole('button', {name: /^README\.md/}))
  expect(onSelectItem).toHaveBeenCalledWith('README.md')
})

test('not analyzed lists the files with their reason, the files still read, and the failed files', () => {
  const {retry} = renderView({
    items: [
      diffItem({path: CODE_PATH}),
      diffItem({path: 'logo.svg'}),
      diffItem({path: 'src/table.ts'}),
      diffItem({path: 'src/empty.ts'}),
      diffItem({path: 'src/waiting.ts'}),
      diffItem({path: 'src/broken.ts'}),
    ],
    entries: [
      readEntry(CODE_PATH, [exported({type: 'added', qualifiedName: 'openSession'})]),
      readEntry('logo.svg', [], {language: null}),
      readEntry('src/table.ts', [], {skipped: 'too-large'}),
      readEntry('src/empty.ts', []),
      {itemId: 'src/broken.ts', name: 'src/broken.ts', status: 'error', error: 'GitHub said no.'},
    ],
  })
  const part = within(screen.getByRole('region', {name: 'Not analyzed'}))

  expect(part.getByText('No grammar for this kind of file.')).toBeInTheDocument()
  expect(part.getByText('Too large to read.')).toBeInTheDocument()
  expect(part.getByText('No symbol change found.')).toBeInTheDocument()
  expect(part.getByText('Still reading 1 file.')).toBeInTheDocument()
  expect(part.getByRole('list', {name: /^Could not read/})).toHaveTextContent('GitHub said no.')
  expect(screen.getByText(/Still reading 1 file, so the counts can change\.$/)).toBeInTheDocument()

  fireEvent.click(part.getByRole('button', {name: 'Retry'}))
  expect(retry).toHaveBeenCalledOnce()
})

test('before the first result the page says that it reads the code', () => {
  renderView({items: [diffItem({path: CODE_PATH}), diffItem({path: 'README.md'})]})

  expect(screen.getByText('Reading the changed code')).toBeInTheDocument()
  expect(screen.getByText('Reading the symbols of 1 file.')).toBeInTheDocument()
})

test('when every code file failed the page shows the message and a retry', () => {
  const {retry} = renderView({
    items: [diffItem({path: CODE_PATH})],
    entries: [{itemId: CODE_PATH, name: CODE_PATH, status: 'error', error: 'Rate limit.'}],
  })

  expect(screen.getByText('Could not read this diff')).toBeInTheDocument()
  expect(screen.getByText('Rate limit.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', {name: 'Retry'}))
  expect(retry).toHaveBeenCalledOnce()
})

test('a diff with no files says so', () => {
  renderView({})

  expect(screen.getByText('No changed files')).toBeInTheDocument()
})

test('a diff that still streams shows no page until it ends', () => {
  renderView({isDiffStreaming: true})

  expect(screen.getByText('Loading the diff')).toBeInTheDocument()
  expect(screen.queryByText('No changed files')).not.toBeInTheDocument()
})

test('a diff source without symbols says why', () => {
  renderView({canReadSymbols: false, items: [diffItem({path: CODE_PATH})]})

  expect(screen.getByText('No symbols for this diff')).toBeInTheDocument()
})
