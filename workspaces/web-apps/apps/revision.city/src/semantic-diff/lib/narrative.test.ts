import {expect, test} from 'vitest'

import type {
  SymbolChange,
  SymbolChangeType,
  SymbolDiff,
  SymbolRange,
} from '@/symbols/lib/code-symbol'
import {
  buildNarrative,
  NARRATIVE_SECTION_ORDER,
  type NarrativeFileDiff,
  type NarrativeSection,
  type NarrativeSymbolDiffState,
} from './narrative'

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

interface ReadFileDiffParams extends Partial<Omit<NarrativeFileDiff, 'symbolDiffState'>> {
  readonly path: string
  readonly changes?: readonly SymbolChange[]
  readonly diff?: Partial<SymbolDiff>
}

function readFileDiff({
  path,
  changes = [],
  diff,
  ...fields
}: ReadFileDiffParams): NarrativeFileDiff {
  const summary = {added: 0, deleted: 0, modified: 0, moved: 0, renamed: 0}
  const symbolDiffState: NarrativeSymbolDiffState = {
    status: 'read',
    diff: {path, language: 'typescript', changes, summary, ...diff},
  }
  return {itemId: `item-${path}`, path, changeType: 'change', symbolDiffState, ...fields}
}

function pendingFileDiff(path: string, fields: Partial<NarrativeFileDiff> = {}): NarrativeFileDiff {
  const symbolDiffState: NarrativeSymbolDiffState = {status: 'pending'}
  return {itemId: `item-${path}`, path, changeType: 'change', symbolDiffState, ...fields}
}

function failedFileDiff(path: string, fields: Partial<NarrativeFileDiff> = {}): NarrativeFileDiff {
  const message = `Could not read ${path}.`
  const symbolDiffState: NarrativeSymbolDiffState = {status: 'failed', message}
  return {itemId: `item-${path}`, path, changeType: 'change', symbolDiffState, ...fields}
}

type NarrativeEntry = NarrativeSection['entries'][number]

function describeEntry(entry: NarrativeEntry): string {
  if (entry.subject === 'symbolChange') {
    const nestedNames = entry.nestedChanges.map((change) => change.qualifiedName)
    const nested = nestedNames.length === 0 ? '' : ` [${nestedNames.join(', ')}]`
    return `${entry.file.path} ${entry.change.type} ${entry.change.qualifiedName}${nested}`
  }
  if (entry.subject === 'movedFile') {
    return `${entry.file.previousPath} -> ${entry.file.path}`
  }
  if (entry.subject === 'fileWithoutSymbolChanges') {
    return `${entry.file.path} ${entry.reason}`
  }
  return `${entry.file.path} ${entry.symbols.status}`
}

function describeSections(fileDiffs: readonly NarrativeFileDiff[]): Record<string, string[]> {
  const {sections} = buildNarrative({fileDiffs})
  return Object.fromEntries(sections.map(({name, entries}) => [name, entries.map(describeEntry)]))
}

const MIXED_DIFF = [
  readFileDiff({
    path: 'src/api.ts',
    changes: [
      added('Cache', {kind: 'class', newRange: lines(10, 20)}),
      added('Cache.get', {kind: 'method', newRange: lines(12, 14)}),
      modified('createClient', EXPORTED),
      renamed('parseUrl', {previousQualifiedName: 'parseURL'}),
      moved('Client.close'),
    ],
  }),
  readFileDiff({
    path: 'src/new-name.ts',
    previousPath: 'src/old-name.ts',
    changeType: 'rename-pure',
    diff: {language: null},
  }),
  readFileDiff({
    path: 'src/widget.ts',
    changeType: 'new',
    changes: [
      added('Widget', {...EXPORTED, newRange: lines(1, 5)}),
      added('Widget.render', {newRange: lines(2, 3)}),
    ],
  }),
  readFileDiff({
    path: 'src/legacy.ts',
    changeType: 'deleted',
    changes: [deleted('legacy', {...EXPORTED, oldRange: lines(1, 3)})],
  }),
  readFileDiff({path: 'README.md', diff: {language: null}}),
  pendingFileDiff('src/pending.ts'),
  failedFileDiff('src/broken.ts'),
]

test('an exported symbol that is added, deleted or modified is an exported change', () => {
  const changes = [added('start', EXPORTED), modified('run', EXPORTED), deleted('stop', EXPORTED)]
  expect(describeSections([readFileDiff({path: 'a.ts', changes})])).toEqual({
    exportedChanges: ['a.ts added start', 'a.ts modified run', 'a.ts deleted stop'],
  })
})

test('a renamed or moved exported symbol whose body changed is an exported change', () => {
  const bodyChanged = {...EXPORTED, bodyChanged: true}
  const changes = [renamed('run', bodyChanged), moved('stop', bodyChanged)]
  expect(describeSections([readFileDiff({path: 'a.ts', changes})])).toEqual({
    exportedChanges: ['a.ts renamed run', 'a.ts moved stop'],
  })
})

test('a rename that keeps the body is renamed only, exported or not', () => {
  const changes = [
    renamed('run', EXPORTED),
    renamed('stop', {isExported: false, bodyChanged: false}),
  ]
  expect(describeSections([readFileDiff({path: 'a.ts', changes})])).toEqual({
    renamedOnly: ['a.ts renamed run', 'a.ts renamed stop'],
  })
})

test('a move that keeps the body is moved only, and so is a file that only moved', () => {
  const fileDiffs = [
    readFileDiff({path: 'a.ts', changes: [moved('run', EXPORTED)]}),
    readFileDiff({
      path: 'new/b.ts',
      previousPath: 'old/b.ts',
      changeType: 'rename-pure',
      diff: {language: null},
    }),
    pendingFileDiff('new/c.ts', {previousPath: 'old/c.ts', changeType: 'rename-pure'}),
  ]
  expect(describeSections(fileDiffs)).toEqual({
    movedOnly: ['a.ts moved run', 'old/b.ts -> new/b.ts', 'old/c.ts -> new/c.ts'],
  })
})

test('every other symbol change of a changed file is an other symbol change', () => {
  const changes = [
    added('start', {isExported: false}),
    modified('run'),
    renamed('stop', {bodyChanged: true}),
    moved('reset', {isExported: false, bodyChanged: true}),
  ]
  const fileDiff = readFileDiff({path: 'b.ts', changeType: 'rename-changed', changes})
  expect(describeSections([fileDiff])).toEqual({
    otherSymbolChanges: [
      'b.ts added start',
      'b.ts modified run',
      'b.ts renamed stop',
      'b.ts moved reset',
    ],
  })
})

test('a new or deleted file is one entry with its count of symbols and its exported names', () => {
  const fileDiffs = [
    readFileDiff({
      path: 'a.ts',
      changeType: 'new',
      changes: [
        added('Widget', {...EXPORTED, newRange: lines(1, 9)}),
        added('Widget.render', {...EXPORTED, newRange: lines(2, 4)}),
        added('helper', {isExported: false, newRange: lines(11, 13)}),
        added('VERSION', {...EXPORTED, newRange: lines(15, 15)}),
      ],
    }),
    readFileDiff({
      path: 'b.ts',
      changeType: 'deleted',
      changes: [deleted('legacy', {...EXPORTED, oldRange: lines(1, 3)}), deleted('helper')],
    }),
  ]
  expect(buildNarrative({fileDiffs}).sections).toEqual([
    {
      name: 'newFiles',
      entries: [
        {
          subject: 'newFile',
          file: {itemId: 'item-a.ts', path: 'a.ts'},
          symbols: {status: 'read', symbolCount: 4, exportedSymbolNames: ['Widget', 'VERSION']},
        },
      ],
    },
    {
      name: 'deletedFiles',
      entries: [
        {
          subject: 'deletedFile',
          file: {itemId: 'item-b.ts', path: 'b.ts'},
          symbols: {status: 'read', symbolCount: 2, exportedSymbolNames: ['legacy']},
        },
      ],
    },
  ])
})

test('a new or deleted file says when its symbols are not known', () => {
  const fileDiffs = [
    pendingFileDiff('a.ts', {changeType: 'new'}),
    failedFileDiff('b.ts', {changeType: 'new'}),
    readFileDiff({path: 'c.md', changeType: 'deleted', diff: {language: null}}),
    readFileDiff({path: 'd.ts', changeType: 'deleted', diff: {skipped: 'too-large'}}),
  ]
  expect(describeSections(fileDiffs)).toEqual({
    newFiles: ['a.ts pending', 'b.ts failed'],
    deletedFiles: ['c.md noGrammar', 'd.ts tooLarge'],
  })
})

test('a read file with no symbol changes says why', () => {
  const fileDiffs = [
    readFileDiff({path: 'a.md', diff: {language: null}}),
    readFileDiff({path: 'b.ts', diff: {skipped: 'too-large'}}),
    readFileDiff({path: 'c.ts'}),
    pendingFileDiff('d.ts'),
    failedFileDiff('e.ts'),
  ]
  expect(describeSections(fileDiffs)).toEqual({
    noSymbolChanges: ['a.md noGrammar', 'b.ts tooLarge', 'c.ts noneFound'],
  })
})

test('an added symbol inside another added symbol folds into the outer entry', () => {
  const changes = [
    added('Widget', {newRange: lines(1, 20)}),
    added('Widget.render', {newRange: lines(2, 5)}),
    added('Widget.Part', {newRange: lines(6, 15)}),
    added('Widget.Part.draw', {newRange: lines(7, 9)}),
    added('helper', {newRange: lines(22, 24)}),
    added('first', {newRange: lines(30, 30)}),
    added('second', {newRange: lines(30, 30)}),
  ]
  expect(describeSections([readFileDiff({path: 'a.ts', changes})])).toEqual({
    otherSymbolChanges: [
      'a.ts added Widget [Widget.render, Widget.Part, Widget.Part.draw]',
      'a.ts added helper',
      'a.ts added first',
      'a.ts added second',
    ],
  })
})

const EARLY_OUTER = added('early', {newRange: lines(1, 10)})
const LATE_OUTER = added('late', {newRange: lines(5, 15)})

test.each([
  {
    outerChanges: [EARLY_OUTER, LATE_OUTER],
    folded: ['a.ts added early [inner]', 'a.ts added late'],
  },
  {
    outerChanges: [LATE_OUTER, EARLY_OUTER],
    folded: ['a.ts added late [inner]', 'a.ts added early'],
  },
])(
  'a symbol inside two overlapping symbols folds into the first of them: $folded.0',
  ({outerChanges, folded}) => {
    const changes = [...outerChanges, added('inner', {newRange: lines(6, 8)})]
    expect(describeSections([readFileDiff({path: 'a.ts', changes})])).toEqual({
      otherSymbolChanges: folded,
    })
  },
)

test('a deleted symbol inside another deleted symbol folds by its old range', () => {
  const changes = [
    deleted('Widget', {...EXPORTED, oldRange: lines(1, 10)}),
    deleted('Widget.render', {...EXPORTED, oldRange: lines(2, 4)}),
  ]
  expect(describeSections([readFileDiff({path: 'a.ts', changes})])).toEqual({
    exportedChanges: ['a.ts deleted Widget [Widget.render]'],
  })
})

test('a symbol change folds only into a change of the same type with a range', () => {
  const changes = [
    modified('Widget', {oldRange: lines(1, 20), newRange: lines(1, 20)}),
    added('Widget.render', {newRange: lines(2, 5)}),
    deleted('Widget.draw', {oldRange: lines(6, 8)}),
    added('Shape'),
    added('Shape.area', {newRange: lines(22, 23)}),
  ]
  expect(describeSections([readFileDiff({path: 'a.ts', changes})])).toEqual({
    otherSymbolChanges: [
      'a.ts modified Widget',
      'a.ts added Widget.render',
      'a.ts deleted Widget.draw',
      'a.ts added Shape',
      'a.ts added Shape.area',
    ],
  })
})

test('entries keep the order of the files, and inside a file the order of the changes', () => {
  const fileDiffs = [
    readFileDiff({path: 'z.ts', changes: [modified('zeta', EXPORTED), added('alpha', EXPORTED)]}),
    readFileDiff({path: 'a.ts', changes: [deleted('beta', EXPORTED)]}),
  ]
  expect(describeSections(fileDiffs)).toEqual({
    exportedChanges: ['z.ts modified zeta', 'z.ts added alpha', 'a.ts deleted beta'],
  })
})

test('the sections follow NARRATIVE_SECTION_ORDER and leave out the empty ones', () => {
  const sectionNames = buildNarrative({fileDiffs: MIXED_DIFF}).sections.map(({name}) => name)
  expect(sectionNames).toEqual([
    'exportedChanges',
    'renamedOnly',
    'movedOnly',
    'otherSymbolChanges',
    'newFiles',
    'deletedFiles',
    'noSymbolChanges',
  ])
  expect(sectionNames).toEqual(NARRATIVE_SECTION_ORDER)
  const someSections = buildNarrative({fileDiffs: MIXED_DIFF.slice(2, 4)}).sections
  expect(someSections.map(({name}) => name)).toEqual(['newFiles', 'deletedFiles'])
})

test('every symbol change of a read file is in exactly one section or is folded', () => {
  const entries = buildNarrative({fileDiffs: MIXED_DIFF}).sections.flatMap(
    (section): readonly NarrativeEntry[] => section.entries,
  )
  const placedChanges = entries.flatMap((entry) =>
    entry.subject === 'symbolChange' ? [entry.change, ...entry.nestedChanges] : [],
  )
  const changesInChangedFiles = MIXED_DIFF.flatMap(({changeType, symbolDiffState}) =>
    symbolDiffState.status === 'read' && changeType !== 'new' && changeType !== 'deleted'
      ? symbolDiffState.diff.changes
      : [],
  )
  expect(placedChanges).toHaveLength(changesInChangedFiles.length)
  expect(new Set(placedChanges)).toEqual(new Set(changesInChangedFiles))
  const symbolCounts = entries.flatMap((entry) =>
    'symbols' in entry && entry.symbols.status === 'read' ? [entry.symbols.symbolCount] : [],
  )
  expect(symbolCounts).toEqual([2, 1])
})

test('the narrative counts the pending files and lists the failed files with their messages', () => {
  const narrative = buildNarrative({fileDiffs: MIXED_DIFF})
  expect(narrative.pendingFileCount).toBe(1)
  expect(narrative.failedFiles).toEqual([
    {
      file: {itemId: 'item-src/broken.ts', path: 'src/broken.ts'},
      message: 'Could not read src/broken.ts.',
    },
  ])
})

test('the lead counts the files and the entries of each section', () => {
  expect(buildNarrative({fileDiffs: MIXED_DIFF}).lead).toEqual({
    fileCount: 7,
    entryCountBySection: {
      exportedChanges: 1,
      renamedOnly: 1,
      movedOnly: 2,
      otherSymbolChanges: 1,
      newFiles: 1,
      deletedFiles: 1,
      noSymbolChanges: 1,
    },
  })
})

const NO_ENTRY_COUNTS = {
  exportedChanges: 0,
  renamedOnly: 0,
  movedOnly: 0,
  otherSymbolChanges: 0,
  newFiles: 0,
  deletedFiles: 0,
  noSymbolChanges: 0,
}

test('an empty diff, a diff with nothing read and a diff where every read failed are normal', () => {
  expect(buildNarrative({fileDiffs: []})).toEqual({
    lead: {fileCount: 0, entryCountBySection: NO_ENTRY_COUNTS},
    sections: [],
    pendingFileCount: 0,
    failedFiles: [],
  })
  const pending = buildNarrative({fileDiffs: [pendingFileDiff('a.ts'), pendingFileDiff('b.ts')]})
  expect(pending).toEqual({
    lead: {fileCount: 2, entryCountBySection: NO_ENTRY_COUNTS},
    sections: [],
    pendingFileCount: 2,
    failedFiles: [],
  })
  const failed = buildNarrative({fileDiffs: [failedFileDiff('a.ts'), failedFileDiff('b.ts')]})
  expect(failed.sections).toEqual([])
  expect(failed.pendingFileCount).toBe(0)
  expect(failed.failedFiles.map(({file}) => file.path)).toEqual(['a.ts', 'b.ts'])
})
