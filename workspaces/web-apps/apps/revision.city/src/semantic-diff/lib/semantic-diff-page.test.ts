import {expect, test} from 'vitest'

import type {
  SymbolChange,
  SymbolChangeType,
  SymbolDiff,
  SymbolRange,
} from '@/symbols/lib/code-symbol'
import type {NarrativeSymbolChangeEntry, NarrativeSymbolDiffState} from './narrative'
import {
  buildSemanticDiffPage,
  type Effect,
  type EffectReason,
  type InsideFilesEntry,
  type MovesAndRenamesEntry,
  type PublicSurfaceRow,
  type SemanticDiffFileDiff,
  type SemanticDiffPage,
} from './semantic-diff-page'

function changeOfType(type: SymbolChangeType) {
  return (qualifiedName: string, fields: Partial<SymbolChange> = {}): SymbolChange => ({
    type,
    kind: 'function',
    name: qualifiedName,
    qualifiedName,
    ...fields,
  })
}

const added = changeOfType('added')
const deleted = changeOfType('deleted')
const modified = changeOfType('modified')
const renamed = changeOfType('renamed')
const moved = changeOfType('moved')

const EXPORTED = {isExported: true}

function lines(startLine: number, endLine: number): SymbolRange {
  return {startLine, endLine}
}

type FileDiffFields = Partial<Omit<SemanticDiffFileDiff, 'symbolDiffState'>>

interface ReadFileDiffParams extends FileDiffFields {
  readonly path: string
  readonly changes?: readonly SymbolChange[]
  readonly diff?: Partial<SymbolDiff>
}

function readFileDiff({
  path,
  changes = [],
  diff,
  ...fields
}: ReadFileDiffParams): SemanticDiffFileDiff {
  const summary = {added: 0, deleted: 0, modified: 0, moved: 0, renamed: 0}
  const symbolDiffState: NarrativeSymbolDiffState = {
    status: 'read',
    diff: {path, language: 'typescript', changes, summary, ...diff},
  }
  return fileDiffWithState({path, symbolDiffState, ...fields})
}

function pendingFileDiff(path: string, fields: FileDiffFields = {}): SemanticDiffFileDiff {
  return fileDiffWithState({path, symbolDiffState: {status: 'pending'}, ...fields})
}

function failedFileDiff(path: string, fields: FileDiffFields = {}): SemanticDiffFileDiff {
  const symbolDiffState: NarrativeSymbolDiffState = {status: 'failed', message: `No ${path}.`}
  return fileDiffWithState({path, symbolDiffState, ...fields})
}

interface FileDiffWithStateParams extends FileDiffFields {
  readonly path: string
  readonly symbolDiffState: NarrativeSymbolDiffState
}

function fileDiffWithState(fields: FileDiffWithStateParams): SemanticDiffFileDiff {
  return {
    itemId: `item-${fields.path}`,
    changeType: 'change',
    addedLineCount: 1,
    deletedLineCount: 1,
    ...fields,
  }
}

function describeChange({file, change, nestedChanges}: NarrativeSymbolChangeEntry): string {
  const nestedNames = nestedChanges.map(({qualifiedName}) => qualifiedName)
  const nested = nestedNames.length === 0 ? '' : ` [${nestedNames.join(', ')}]`
  return `${file.path} ${change.type} ${change.qualifiedName}${nested}`
}

function describeRow(row: PublicSurfaceRow): string {
  const subject =
    row.subject === 'symbolChange'
      ? describeChange(row)
      : `${row.file.path} ${row.subject} [${row.exportedSymbolNames.join(', ')}]`
  return `${row.effect} ${row.reason}: ${subject}`
}

function describeMoveOrRename(entry: MovesAndRenamesEntry): string {
  return entry.subject === 'symbolChange'
    ? describeChange(entry)
    : `${entry.file.previousPath} -> ${entry.file.path}`
}

function describeInsideFilesEntry(entry: InsideFilesEntry): string {
  return entry.subject === 'symbolChange'
    ? describeChange(entry)
    : `${entry.file.path} ${entry.subject} with ${entry.unexportedSymbolCount} not exported`
}

function describeTestsDocsAndConfig(
  testsDocsAndConfig: SemanticDiffPage['testsDocsAndConfig'],
): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(testsDocsAndConfig).map(([fileClass, files]) => [
      fileClass,
      files.map(
        ({file, changeType, addedLineCount, deletedLineCount}) =>
          `${file.path} ${changeType} +${addedLineCount} -${deletedLineCount}`,
      ),
    ]),
  )
}

function describePublicSurface(fileDiffs: readonly SemanticDiffFileDiff[]): string[] {
  return buildSemanticDiffPage({fileDiffs}).publicSurface.map(describeRow)
}

const SAME_DECLARATIONS = {oldDeclaration: 'f()', newDeclaration: 'f()'}
const CHANGED_DECLARATIONS = {oldDeclaration: 'f()', newDeclaration: 'f(a)'}

test.each<[string, `${Effect} ${EffectReason}`, SymbolChange]>([
  ['an added symbol', 'additive symbolIsNew', added('run', EXPORTED)],
  ['a deleted symbol', 'breaking symbolIsGone', deleted('run', EXPORTED)],
  ['a rename that keeps the code', 'breaking oldNameIsGone', renamed('run', EXPORTED)],
  [
    'a rename that changes the code',
    'breaking oldNameIsGone',
    renamed('run', {...EXPORTED, bodyChanged: true}),
  ],
  ['a move that keeps the code', 'unknown noRuleForMove', moved('A.run', EXPORTED)],
  [
    'a move that changes the code',
    'unknown noRuleForMove',
    moved('A.run', {...EXPORTED, bodyChanged: true}),
  ],
  [
    'a function with the same declaration',
    'compatible declarationIsSame',
    modified('run', {...EXPORTED, ...SAME_DECLARATIONS}),
  ],
  [
    'a method with the same declaration',
    'compatible declarationIsSame',
    modified('A.run', {...EXPORTED, ...SAME_DECLARATIONS, kind: 'method'}),
  ],
  [
    'a constructor with the same declaration',
    'compatible declarationIsSame',
    modified('A.constructor', {...EXPORTED, ...SAME_DECLARATIONS, kind: 'constructor'}),
  ],
  [
    'a class with the same declaration, whose members are the contract',
    'unknown codeChanged',
    modified('A', {...EXPORTED, ...SAME_DECLARATIONS, kind: 'class'}),
  ],
  [
    'a function whose declaration changed',
    'unknown declarationChanged',
    modified('run', {...EXPORTED, ...CHANGED_DECLARATIONS}),
  ],
  [
    'a class whose declaration changed',
    'unknown declarationChanged',
    modified('A', {...EXPORTED, ...CHANGED_DECLARATIONS, kind: 'class'}),
  ],
  [
    'a function with only a new declaration',
    'unknown codeChanged',
    modified('run', {...EXPORTED, newDeclaration: 'f()'}),
  ],
  [
    'a function with only an old declaration',
    'unknown codeChanged',
    modified('run', {...EXPORTED, oldDeclaration: 'f()'}),
  ],
  [
    'an interface, which has no declaration',
    'unknown codeChanged',
    modified('Options', {...EXPORTED, kind: 'interface'}),
  ],
])('the effect of %s is %s', (_case, effectAndReason, change) => {
  const fileDiffs = [readFileDiff({path: 'src/a.ts', changes: [change]})]
  expect(describePublicSurface(fileDiffs)).toEqual([
    `${effectAndReason}: src/a.ts ${change.type} ${change.qualifiedName}`,
  ])
})

test('a row holds its change, with the declarations that the page shows', () => {
  const change = modified('run', {...EXPORTED, ...CHANGED_DECLARATIONS})
  const fileDiffs = [readFileDiff({path: 'src/a.ts', changes: [change]})]
  expect(buildSemanticDiffPage({fileDiffs}).publicSurface).toEqual([
    {
      subject: 'symbolChange',
      file: {itemId: 'item-src/a.ts', path: 'src/a.ts'},
      change,
      nestedChanges: [],
      effect: 'unknown',
      reason: 'declarationChanged',
    },
  ])
})

test('a new file and a deleted file with exported symbols are one row each', () => {
  const fileDiffs = [
    readFileDiff({
      path: 'src/widget.ts',
      changeType: 'new',
      changes: [
        added('Widget', {...EXPORTED, kind: 'class', newRange: lines(1, 9)}),
        added('Widget.render', {...EXPORTED, kind: 'method', newRange: lines(2, 4)}),
        added('helper', {isExported: false, newRange: lines(11, 13)}),
        added('VERSION', {...EXPORTED, kind: 'constant', newRange: lines(15, 15)}),
      ],
    }),
    readFileDiff({
      path: 'src/legacy.ts',
      changeType: 'deleted',
      changes: [deleted('legacy', {...EXPORTED, oldRange: lines(1, 3)})],
    }),
  ]
  expect(buildSemanticDiffPage({fileDiffs}).publicSurface).toEqual([
    {
      subject: 'deletedFile',
      file: {itemId: 'item-src/legacy.ts', path: 'src/legacy.ts'},
      exportedSymbolNames: ['legacy'],
      effect: 'breaking',
      reason: 'fileIsGone',
    },
    {
      subject: 'newFile',
      file: {itemId: 'item-src/widget.ts', path: 'src/widget.ts'},
      exportedSymbolNames: ['Widget', 'VERSION'],
      effect: 'additive',
      reason: 'fileIsNew',
    },
  ])
})

test('a new or deleted file counts its symbols that are not exported inside files', () => {
  const fileDiffs = [
    readFileDiff({
      path: 'src/widget.ts',
      changeType: 'new',
      changes: [
        added('Widget', {...EXPORTED, kind: 'class', newRange: lines(1, 9)}),
        added('Widget.render', {...EXPORTED, kind: 'method', newRange: lines(2, 4)}),
        added('helper', {isExported: false, newRange: lines(11, 13)}),
      ],
    }),
    readFileDiff({
      path: 'src/only-exports.ts',
      changeType: 'new',
      changes: [added('run', EXPORTED)],
    }),
    readFileDiff({
      path: 'src/private.ts',
      changeType: 'deleted',
      changes: [deleted('a'), deleted('b', {isExported: false})],
    }),
  ]
  const page = buildSemanticDiffPage({fileDiffs})
  expect(page.insideFiles.map(describeInsideFilesEntry)).toEqual([
    'src/widget.ts newFile with 1 not exported',
    'src/private.ts deletedFile with 2 not exported',
  ])
  expect(page.publicSurface.map(describeRow)).toEqual([
    'additive fileIsNew: src/widget.ts newFile [Widget]',
    'additive fileIsNew: src/only-exports.ts newFile [run]',
  ])
})

test('public surface rows are breaking, unknown, additive, compatible, and then in diff order', () => {
  const fileDiffs = [
    readFileDiff({
      path: 'src/a.ts',
      changes: [
        modified('a1', {...EXPORTED, ...SAME_DECLARATIONS}),
        added('a2', EXPORTED),
        renamed('a3', EXPORTED),
        modified('a4', EXPORTED),
        deleted('a5', EXPORTED),
      ],
    }),
    readFileDiff({path: 'src/b.ts', changeType: 'deleted', changes: [deleted('b1', EXPORTED)]}),
    readFileDiff({
      path: 'src/c.ts',
      changes: [moved('C.c1', EXPORTED), renamed('c2', {...EXPORTED, bodyChanged: true})],
    }),
    readFileDiff({path: 'src/d.ts', changeType: 'new', changes: [added('d1', EXPORTED)]}),
    readFileDiff({
      path: 'src/e.ts',
      changes: [modified('e1', {...EXPORTED, ...SAME_DECLARATIONS})],
    }),
  ]
  expect(describePublicSurface(fileDiffs)).toEqual([
    'breaking oldNameIsGone: src/a.ts renamed a3',
    'breaking symbolIsGone: src/a.ts deleted a5',
    'breaking fileIsGone: src/b.ts deletedFile [b1]',
    'breaking oldNameIsGone: src/c.ts renamed c2',
    'unknown codeChanged: src/a.ts modified a4',
    'unknown noRuleForMove: src/c.ts moved C.c1',
    'additive symbolIsNew: src/a.ts added a2',
    'additive fileIsNew: src/d.ts newFile [d1]',
    'compatible declarationIsSame: src/a.ts modified a1',
    'compatible declarationIsSame: src/e.ts modified e1',
  ])
})

test('an added exported symbol keeps the symbols inside it on its row', () => {
  const changes = [
    added('Cache', {...EXPORTED, kind: 'class', newRange: lines(10, 20)}),
    added('Cache.get', {...EXPORTED, kind: 'method', newRange: lines(12, 14)}),
  ]
  expect(describePublicSurface([readFileDiff({path: 'src/a.ts', changes})])).toEqual([
    'additive symbolIsNew: src/a.ts added Cache [Cache.get]',
  ])
})

test('moves and renames hold the symbols that are not exported and the files that only moved', () => {
  const fileDiffs = [
    readFileDiff({
      path: 'src/a.ts',
      changes: [
        renamed('parseUrl', {previousQualifiedName: 'parseURL'}),
        renamed('Client', {...EXPORTED, previousQualifiedName: 'Agent'}),
        moved('Client.close', {isExported: false}),
        moved('Client.open', EXPORTED),
      ],
    }),
    readFileDiff({
      path: 'src/new-name.ts',
      previousPath: 'src/old-name.ts',
      changeType: 'rename-pure',
      diff: {language: null},
    }),
  ]
  const page = buildSemanticDiffPage({fileDiffs})
  expect(page.movesAndRenames.map(describeMoveOrRename)).toEqual([
    'src/a.ts renamed parseUrl',
    'src/a.ts moved Client.close',
    'src/old-name.ts -> src/new-name.ts',
  ])
  expect(page.publicSurface.map(describeRow)).toEqual([
    'breaking oldNameIsGone: src/a.ts renamed Client',
    'unknown noRuleForMove: src/a.ts moved Client.open',
  ])
})

test('inside files holds the other symbol changes of the code files', () => {
  const changes = [
    added('helper', {isExported: false}),
    modified('run'),
    renamed('stop', {bodyChanged: true}),
    moved('Widget.reset', {isExported: false, bodyChanged: true}),
  ]
  const page = buildSemanticDiffPage({fileDiffs: [readFileDiff({path: 'src/a.ts', changes})]})
  expect(page.insideFiles.map(describeInsideFilesEntry)).toEqual([
    'src/a.ts added helper',
    'src/a.ts modified run',
    'src/a.ts renamed stop',
    'src/a.ts moved Widget.reset',
  ])
  expect(page.publicSurface).toEqual([])
  expect(page.movesAndRenames).toEqual([])
})

test('the symbol changes of a test, docs or config file show only in tests, docs and config', () => {
  const exportedChanges = [added('helper', EXPORTED), renamed('run', EXPORTED)]
  const fileDiffs = [
    readFileDiff({path: 'src/a.test.ts', changes: exportedChanges, addedLineCount: 7}),
    readFileDiff({path: 'src/b.test.ts', changeType: 'new', changes: exportedChanges}),
    readFileDiff({path: 'README.md', changes: [modified('Usage', {kind: 'heading'})]}),
    readFileDiff({path: 'package.json', changes: [modified('scripts', {kind: 'property'})]}),
    pendingFileDiff('src/c.test.ts'),
    failedFileDiff('config/app.yaml'),
    readFileDiff({path: 'docs/notes.mdx', diff: {language: null}}),
  ]
  const page = buildSemanticDiffPage({fileDiffs})
  expect(page.publicSurface).toEqual([])
  expect(page.movesAndRenames).toEqual([])
  expect(page.insideFiles).toEqual([])
  expect(page.notAnalyzed).toEqual({files: [], pendingFileCount: 0, failedFiles: []})
  expect(describeTestsDocsAndConfig(page.testsDocsAndConfig)).toEqual({
    test: ['src/a.test.ts change +7 -1', 'src/b.test.ts new +1 -1', 'src/c.test.ts change +1 -1'],
    docs: ['README.md change +1 -1', 'docs/notes.mdx change +1 -1'],
    config: ['package.json change +1 -1', 'config/app.yaml change +1 -1'],
  })
})

test('a file in tests, docs and config keeps its previous path', () => {
  const fileDiff = readFileDiff({
    path: 'docs/new.md',
    previousPath: 'docs/old.md',
    changeType: 'rename-pure',
    addedLineCount: 0,
    deletedLineCount: 0,
  })
  expect(buildSemanticDiffPage({fileDiffs: [fileDiff]}).testsDocsAndConfig.docs).toEqual([
    {
      file: {itemId: 'item-docs/new.md', path: 'docs/new.md', previousPath: 'docs/old.md'},
      changeType: 'rename-pure',
      addedLineCount: 0,
      deletedLineCount: 0,
    },
  ])
})

test('not analyzed holds the code files that the page can say nothing about', () => {
  const fileDiffs = [
    readFileDiff({path: 'src/a.ts'}),
    readFileDiff({path: 'src/b.ts', diff: {skipped: 'too-large'}}),
    readFileDiff({path: 'Makefile', diff: {language: null}}),
    readFileDiff({path: 'src/c.ts', changeType: 'new'}),
    readFileDiff({path: 'src/d.zig', changeType: 'new', diff: {language: null}}),
    readFileDiff({path: 'src/e.ts', changeType: 'deleted', diff: {skipped: 'too-large'}}),
    pendingFileDiff('src/f.ts'),
    pendingFileDiff('src/g.ts', {changeType: 'new'}),
    failedFileDiff('src/h.ts'),
    failedFileDiff('src/i.ts', {changeType: 'deleted'}),
  ]
  const page = buildSemanticDiffPage({fileDiffs})
  expect(page.notAnalyzed).toEqual({
    files: [
      {file: {itemId: 'item-src/a.ts', path: 'src/a.ts'}, reason: 'noneFound'},
      {file: {itemId: 'item-src/b.ts', path: 'src/b.ts'}, reason: 'tooLarge'},
      {file: {itemId: 'item-Makefile', path: 'Makefile'}, reason: 'noGrammar'},
      {file: {itemId: 'item-src/c.ts', path: 'src/c.ts'}, reason: 'noneFound'},
      {file: {itemId: 'item-src/d.zig', path: 'src/d.zig'}, reason: 'noGrammar'},
      {file: {itemId: 'item-src/e.ts', path: 'src/e.ts'}, reason: 'tooLarge'},
    ],
    pendingFileCount: 2,
    failedFiles: [
      {file: {itemId: 'item-src/h.ts', path: 'src/h.ts'}, message: 'No src/h.ts.'},
      {file: {itemId: 'item-src/i.ts', path: 'src/i.ts'}, message: 'No src/i.ts.'},
    ],
  })
  expect(page.publicSurface).toEqual([])
  expect(page.insideFiles).toEqual([])
})

const MIXED_DIFF = [
  readFileDiff({
    path: 'src/api.ts',
    addedLineCount: 40,
    deletedLineCount: 12,
    changes: [
      added('Cache', {kind: 'class', newRange: lines(10, 20)}),
      added('Cache.get', {kind: 'method', newRange: lines(12, 14)}),
      modified('createClient', {...EXPORTED, ...SAME_DECLARATIONS}),
      modified('Client', {...EXPORTED, kind: 'class'}),
      renamed('parseUrl', {previousQualifiedName: 'parseURL'}),
      renamed('connect', {...EXPORTED, previousQualifiedName: 'open'}),
      moved('Client.close'),
    ],
  }),
  readFileDiff({
    path: 'src/new-name.ts',
    previousPath: 'src/old-name.ts',
    changeType: 'rename-pure',
    addedLineCount: 0,
    deletedLineCount: 0,
  }),
  readFileDiff({
    path: 'src/widget.ts',
    changeType: 'new',
    addedLineCount: 30,
    deletedLineCount: 0,
    changes: [
      added('Widget', {...EXPORTED, newRange: lines(1, 5)}),
      added('helper', {newRange: lines(7, 9)}),
    ],
  }),
  readFileDiff({
    path: 'src/legacy.ts',
    changeType: 'deleted',
    addedLineCount: 0,
    deletedLineCount: 25,
    changes: [deleted('legacy', {...EXPORTED, oldRange: lines(1, 3)})],
  }),
  readFileDiff({
    path: 'src/api.test.ts',
    addedLineCount: 50,
    deletedLineCount: 5,
    changes: [added('mockClient', EXPORTED)],
  }),
  readFileDiff({path: 'README.md', addedLineCount: 3, deletedLineCount: 2}),
  readFileDiff({path: 'docs/guide.md', addedLineCount: 4, deletedLineCount: 0}),
  readFileDiff({path: 'package.json', addedLineCount: 1, deletedLineCount: 1}),
  pendingFileDiff('src/pending.ts', {addedLineCount: 6, deletedLineCount: 6}),
  failedFileDiff('src/broken.ts', {addedLineCount: 2, deletedLineCount: 0}),
]

test('the lead counts the files, the public surface rows of each effect and the changed lines', () => {
  expect(buildSemanticDiffPage({fileDiffs: MIXED_DIFF}).lead).toEqual({
    fileCount: 10,
    publicSurfaceRowCountByEffect: {breaking: 2, unknown: 1, additive: 1, compatible: 1},
    changedLineCountByFileClass: {code: 121, test: 55, docs: 9, config: 2},
  })
})

test('every symbol change of a code file is in exactly one part or is folded into a row', () => {
  const page = buildSemanticDiffPage({fileDiffs: MIXED_DIFF})
  const symbolChangeEntries = [
    ...page.publicSurface,
    ...page.movesAndRenames,
    ...page.insideFiles,
  ].flatMap((entry) => (entry.subject === 'symbolChange' ? [entry] : []))
  const placedChanges = [
    ...symbolChangeEntries.map(({change}) => change),
    ...symbolChangeEntries.flatMap(({nestedChanges}) => nestedChanges),
  ]
  const changesInChangedCodeFiles = MIXED_DIFF.flatMap(({path, changeType, symbolDiffState}) =>
    symbolDiffState.status === 'read' &&
    !path.includes('.test.') &&
    changeType !== 'new' &&
    changeType !== 'deleted'
      ? symbolDiffState.diff.changes
      : [],
  )
  expect(placedChanges).toHaveLength(changesInChangedCodeFiles.length)
  expect(new Set(placedChanges)).toEqual(new Set(changesInChangedCodeFiles))
})

test('an empty diff is an empty page', () => {
  expect(buildSemanticDiffPage({fileDiffs: []})).toEqual({
    lead: {
      fileCount: 0,
      publicSurfaceRowCountByEffect: {breaking: 0, unknown: 0, additive: 0, compatible: 0},
      changedLineCountByFileClass: {code: 0, test: 0, docs: 0, config: 0},
    },
    publicSurface: [],
    movesAndRenames: [],
    insideFiles: [],
    testsDocsAndConfig: {test: [], docs: [], config: []},
    notAnalyzed: {files: [], pendingFileCount: 0, failedFiles: []},
  })
})
