import type {ChangeTypes} from '@pierre/diffs'

import type {SymbolChange, SymbolDiff, SymbolRange} from '@/symbols/lib/code-symbol'

export type NarrativeSymbolDiffState =
  | {readonly status: 'pending'}
  | {readonly status: 'read'; readonly diff: SymbolDiff}
  | {readonly status: 'failed'; readonly message: string}

export interface NarrativeFile {
  readonly itemId: string
  readonly path: string
  readonly previousPath?: string
}

export interface NarrativeFileDiff extends NarrativeFile {
  readonly changeType: ChangeTypes
  readonly symbolDiffState: NarrativeSymbolDiffState
}

export interface NarrativeSymbolChangeEntry {
  readonly subject: 'symbolChange'
  readonly file: NarrativeFile
  readonly change: SymbolChange
  // The added or deleted symbols inside this one. They have no entry of their own.
  readonly nestedChanges: readonly SymbolChange[]
}

export interface NarrativeMovedFileEntry {
  readonly subject: 'movedFile'
  readonly file: NarrativeFile
}

export type NarrativeFileSymbols =
  | {readonly status: 'pending' | 'failed' | 'noGrammar' | 'tooLarge'}
  | {
      readonly status: 'read'
      readonly symbolCount: number
      readonly exportedSymbolNames: readonly string[]
    }

export interface NarrativeNewOrDeletedFileEntry {
  readonly subject: 'newFile' | 'deletedFile'
  readonly file: NarrativeFile
  readonly symbols: NarrativeFileSymbols
}

export type NoSymbolChangesReason = 'noGrammar' | 'tooLarge' | 'noneFound'

export interface NarrativeNoSymbolChangesEntry {
  readonly subject: 'fileWithoutSymbolChanges'
  readonly file: NarrativeFile
  readonly reason: NoSymbolChangesReason
}

interface NarrativeEntriesBySection {
  readonly exportedChanges: readonly NarrativeSymbolChangeEntry[]
  readonly renamedOnly: readonly NarrativeSymbolChangeEntry[]
  readonly movedOnly: readonly (NarrativeMovedFileEntry | NarrativeSymbolChangeEntry)[]
  readonly otherSymbolChanges: readonly NarrativeSymbolChangeEntry[]
  readonly newFiles: readonly NarrativeNewOrDeletedFileEntry[]
  readonly deletedFiles: readonly NarrativeNewOrDeletedFileEntry[]
  readonly noSymbolChanges: readonly NarrativeNoSymbolChangesEntry[]
}

export type NarrativeSectionName = keyof NarrativeEntriesBySection

type NarrativeSectionByName = {
  readonly [Name in NarrativeSectionName]: {
    readonly name: Name
    readonly entries: NarrativeEntriesBySection[Name]
  }
}

export type NarrativeSection = NarrativeSectionByName[NarrativeSectionName]

// A reviewer reads the changes to code that other files can name first, then the renames, then the
// moves. Only the page depends on this order.
export const NARRATIVE_SECTION_ORDER: readonly NarrativeSectionName[] = [
  'exportedChanges',
  'renamedOnly',
  'movedOnly',
  'otherSymbolChanges',
  'newFiles',
  'deletedFiles',
  'noSymbolChanges',
]

export interface NarrativeLead {
  readonly fileCount: number
  readonly entryCountBySection: Readonly<Record<NarrativeSectionName, number>>
}

export interface NarrativeFailedFile {
  readonly file: NarrativeFile
  readonly message: string
}

export interface Narrative {
  readonly lead: NarrativeLead
  // It holds only the sections that have entries, in the order of NARRATIVE_SECTION_ORDER.
  readonly sections: readonly NarrativeSection[]
  readonly pendingFileCount: number
  readonly failedFiles: readonly NarrativeFailedFile[]
}

export interface BuildNarrativeParams {
  // One for each file diff, in the order of the diff.
  readonly fileDiffs: readonly NarrativeFileDiff[]
}

export function buildNarrative({fileDiffs}: BuildNarrativeParams): Narrative {
  const entriesByFile = fileDiffs.map(listFileEntries)
  const entriesBySection: NarrativeEntriesBySection = {
    exportedChanges: entriesByFile.flatMap((entries) => entries.exportedChanges),
    renamedOnly: entriesByFile.flatMap((entries) => entries.renamedOnly),
    movedOnly: entriesByFile.flatMap((entries) => entries.movedOnly),
    otherSymbolChanges: entriesByFile.flatMap((entries) => entries.otherSymbolChanges),
    newFiles: entriesByFile.flatMap((entries) => entries.newFiles),
    deletedFiles: entriesByFile.flatMap((entries) => entries.deletedFiles),
    noSymbolChanges: entriesByFile.flatMap((entries) => entries.noSymbolChanges),
  }
  const sectionsByName = nameSections(entriesBySection)
  return {
    lead: {fileCount: fileDiffs.length, entryCountBySection: countEntries(entriesBySection)},
    sections: NARRATIVE_SECTION_ORDER.map((name) => sectionsByName[name]).filter(
      (section) => section.entries.length > 0,
    ),
    pendingFileCount: fileDiffs.filter(({symbolDiffState}) => symbolDiffState.status === 'pending')
      .length,
    failedFiles: fileDiffs.flatMap((fileDiff) =>
      fileDiff.symbolDiffState.status === 'failed'
        ? [{file: toNarrativeFile(fileDiff), message: fileDiff.symbolDiffState.message}]
        : [],
    ),
  }
}

const NO_ENTRIES: NarrativeEntriesBySection = {
  exportedChanges: [],
  renamedOnly: [],
  movedOnly: [],
  otherSymbolChanges: [],
  newFiles: [],
  deletedFiles: [],
  noSymbolChanges: [],
}

function listFileEntries(fileDiff: NarrativeFileDiff): NarrativeEntriesBySection {
  const file = toNarrativeFile(fileDiff)
  switch (fileDiff.changeType) {
    case 'new': {
      const symbols = describeFileSymbols(fileDiff.symbolDiffState)
      return {...NO_ENTRIES, newFiles: [{subject: 'newFile', file, symbols}]}
    }
    case 'deleted': {
      const symbols = describeFileSymbols(fileDiff.symbolDiffState)
      return {...NO_ENTRIES, deletedFiles: [{subject: 'deletedFile', file, symbols}]}
    }
    default:
      return listChangedFileEntries({file, fileDiff})
  }
}

interface ListChangedFileEntriesParams {
  readonly file: NarrativeFile
  readonly fileDiff: NarrativeFileDiff
}

function listChangedFileEntries({
  file,
  fileDiff,
}: ListChangedFileEntriesParams): NarrativeEntriesBySection {
  const diff =
    fileDiff.symbolDiffState.status === 'read' ? fileDiff.symbolDiffState.diff : undefined
  const changeEntries = foldNestedChanges(diff?.changes ?? []).map(
    ({change, nestedChanges}): NarrativeSymbolChangeEntry => ({
      subject: 'symbolChange',
      file,
      change,
      nestedChanges,
    }),
  )
  const listSection = (name: SymbolChangeSectionName) =>
    changeEntries.filter((entry) => findSymbolChangeSection(entry.change) === name)
  const isPureRename = fileDiff.changeType === 'rename-pure'
  const movedFiles: readonly NarrativeMovedFileEntry[] = isPureRename
    ? [{subject: 'movedFile', file}]
    : []
  const filesWithoutSymbolChanges: readonly NarrativeNoSymbolChangesEntry[] =
    diff === undefined || isPureRename || diff.changes.length > 0
      ? []
      : [
          {
            subject: 'fileWithoutSymbolChanges',
            file,
            reason: findNotDiffedReason(diff) ?? 'noneFound',
          },
        ]
  return {
    ...NO_ENTRIES,
    exportedChanges: listSection('exportedChanges'),
    renamedOnly: listSection('renamedOnly'),
    movedOnly: [...movedFiles, ...listSection('movedOnly')],
    otherSymbolChanges: listSection('otherSymbolChanges'),
    noSymbolChanges: filesWithoutSymbolChanges,
  }
}

type SymbolChangeSectionName =
  | 'exportedChanges'
  | 'renamedOnly'
  | 'movedOnly'
  | 'otherSymbolChanges'

function findSymbolChangeSection(change: SymbolChange): SymbolChangeSectionName {
  const isBodyKept = change.bodyChanged !== true
  if (change.type === 'renamed' && isBodyKept) {
    return 'renamedOnly'
  }
  if (change.type === 'moved' && isBodyKept) {
    return 'movedOnly'
  }
  return change.isExported === true ? 'exportedChanges' : 'otherSymbolChanges'
}

function describeFileSymbols(symbolDiffState: NarrativeSymbolDiffState): NarrativeFileSymbols {
  if (symbolDiffState.status !== 'read') {
    return {status: symbolDiffState.status}
  }
  const {diff} = symbolDiffState
  const notDiffedReason = findNotDiffedReason(diff)
  if (notDiffedReason !== undefined) {
    return {status: notDiffedReason}
  }
  const exportedChanges = diff.changes.filter((change) => change.isExported === true)
  return {
    status: 'read',
    symbolCount: diff.changes.length,
    exportedSymbolNames: foldNestedChanges(exportedChanges).map(({change}) => change.qualifiedName),
  }
}

function findNotDiffedReason(diff: SymbolDiff): 'noGrammar' | 'tooLarge' | undefined {
  if (diff.skipped === 'too-large') {
    return 'tooLarge'
  }
  return diff.language === null ? 'noGrammar' : undefined
}

interface FoldedChange {
  readonly change: SymbolChange
  readonly nestedChanges: readonly SymbolChange[]
}

// A new class with ten methods is one entry, not eleven. A change inside two outer changes
// belongs to the first of them. Two symbols on the same lines do not fold, because a line range
// cannot tell which one holds the other.
export function foldNestedChanges(changes: readonly SymbolChange[]): readonly FoldedChange[] {
  const rangedChanges = changes.flatMap((change, order) => {
    const range = findFoldRange(change)
    return range === undefined ? [] : [{change, range, order}]
  })
  const outerByNestedChange = new Map(
    FOLDED_CHANGE_TYPES.flatMap((type) =>
      pairNestedWithOuterChanges(rangedChanges.filter(({change}) => change.type === type)),
    ),
  )
  const outerChanges = changes.filter((change) => !outerByNestedChange.has(change))
  const nestedChangesByOuter = new Map(
    outerChanges.map((change): [SymbolChange, SymbolChange[]] => [change, []]),
  )
  for (const change of changes) {
    const outer = outerByNestedChange.get(change)
    if (outer !== undefined) {
      nestedChangesByOuter.get(outer)?.push(change)
    }
  }
  return outerChanges.map((change) => ({
    change,
    nestedChanges: nestedChangesByOuter.get(change) ?? [],
  }))
}

const FOLDED_CHANGE_TYPES = ['added', 'deleted'] as const

interface RangedChange {
  readonly change: SymbolChange
  readonly range: SymbolRange
  readonly order: number
}

// One walk in line order, so that a file with thousands of changes stays fast.
function pairNestedWithOuterChanges(
  rangedChanges: readonly RangedChange[],
): readonly (readonly [SymbolChange, SymbolChange])[] {
  const inLineOrder = rangedChanges.toSorted(
    (first, second) =>
      first.range.startLine - second.range.startLine || second.range.endLine - first.range.endLine,
  )
  const outers: RangedChange[] = []
  const inners: RangedChange[] = []
  let lastEndLineOfEarlierStarts = Number.NEGATIVE_INFINITY
  let lastEndLineOfSameStart = Number.NEGATIVE_INFINITY
  for (const [index, rangedChange] of inLineOrder.entries()) {
    const {startLine, endLine} = rangedChange.range
    if (index === 0 || inLineOrder[index - 1].range.startLine !== startLine) {
      lastEndLineOfEarlierStarts = Math.max(lastEndLineOfEarlierStarts, lastEndLineOfSameStart)
      lastEndLineOfSameStart = endLine
    }
    const isNested = lastEndLineOfEarlierStarts >= endLine || lastEndLineOfSameStart > endLine
    if (isNested) {
      inners.push(rangedChange)
    } else {
      outers.push(rangedChange)
    }
  }
  return inners.map((inner) => [inner.change, findFirstOuter({outers, inner}).change])
}

interface FindFirstOuterParams {
  // In line order. No outer holds another, so their end lines are in line order too.
  readonly outers: readonly RangedChange[]
  readonly inner: RangedChange
}

function findFirstOuter({outers, inner}: FindFirstOuterParams): RangedChange {
  const lastIndex = findLastIndexStartingBy({outers, startLine: inner.range.startLine})
  let first = outers[lastIndex]
  for (
    let index = lastIndex - 1;
    index >= 0 && outers[index].range.endLine >= inner.range.endLine;
    index--
  ) {
    if (outers[index].order < first.order) {
      first = outers[index]
    }
  }
  return first
}

interface FindLastIndexStartingByParams {
  readonly outers: readonly RangedChange[]
  readonly startLine: number
}

function findLastIndexStartingBy({outers, startLine}: FindLastIndexStartingByParams): number {
  let low = 0
  let high = outers.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (outers[middle].range.startLine <= startLine) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return low - 1
}

function findFoldRange(change: SymbolChange): SymbolRange | undefined {
  if (change.type === 'added') {
    return change.newRange
  }
  return change.type === 'deleted' ? change.oldRange : undefined
}

function nameSections(entriesBySection: NarrativeEntriesBySection): NarrativeSectionByName {
  return {
    exportedChanges: {name: 'exportedChanges', entries: entriesBySection.exportedChanges},
    renamedOnly: {name: 'renamedOnly', entries: entriesBySection.renamedOnly},
    movedOnly: {name: 'movedOnly', entries: entriesBySection.movedOnly},
    otherSymbolChanges: {name: 'otherSymbolChanges', entries: entriesBySection.otherSymbolChanges},
    newFiles: {name: 'newFiles', entries: entriesBySection.newFiles},
    deletedFiles: {name: 'deletedFiles', entries: entriesBySection.deletedFiles},
    noSymbolChanges: {name: 'noSymbolChanges', entries: entriesBySection.noSymbolChanges},
  }
}

function countEntries(
  entriesBySection: NarrativeEntriesBySection,
): NarrativeLead['entryCountBySection'] {
  return {
    exportedChanges: entriesBySection.exportedChanges.length,
    renamedOnly: entriesBySection.renamedOnly.length,
    movedOnly: entriesBySection.movedOnly.length,
    otherSymbolChanges: entriesBySection.otherSymbolChanges.length,
    newFiles: entriesBySection.newFiles.length,
    deletedFiles: entriesBySection.deletedFiles.length,
    noSymbolChanges: entriesBySection.noSymbolChanges.length,
  }
}

function toNarrativeFile({itemId, path, previousPath}: NarrativeFile): NarrativeFile {
  return previousPath === undefined ? {itemId, path} : {itemId, path, previousPath}
}
