import type {ChangeTypes} from '@pierre/diffs'

import type {SymbolChange, SymbolChangeType, SymbolKind} from '@/symbols/lib/code-symbol'
import {classifyFile, type FileClass} from './classify-file'
import {
  buildNarrative,
  type Narrative,
  type NarrativeFailedFile,
  type NarrativeFile,
  type NarrativeFileDiff,
  type NarrativeMovedFileEntry,
  type NarrativeNewOrDeletedFileEntry,
  type NarrativeSection,
  type NarrativeSectionName,
  type NarrativeSymbolChangeEntry,
  type NoSymbolChangesReason,
} from './narrative'

export interface SemanticDiffFileDiff extends NarrativeFileDiff {
  readonly addedLineCount: number
  readonly deletedLineCount: number
}

export type Effect = 'breaking' | 'unknown' | 'additive' | 'compatible'

export const EFFECT_ORDER: readonly Effect[] = ['breaking', 'unknown', 'additive', 'compatible']

export type EffectReason =
  | 'symbolIsNew'
  | 'fileIsNew'
  | 'symbolIsGone'
  | 'fileIsGone'
  | 'nowExported'
  | 'noLongerExported'
  | 'oldNameIsGone'
  | 'noRuleForMove'
  | 'declarationIsSame'
  | 'declarationChanged'
  | 'codeChanged'

export interface EffectWithReason {
  readonly effect: Effect
  readonly reason: EffectReason
}

const EFFECT_BY_CHANGE_TYPE: Readonly<
  Record<Exclude<SymbolChangeType, 'modified'>, EffectWithReason>
> = {
  added: {effect: 'additive', reason: 'symbolIsNew'},
  deleted: {effect: 'breaking', reason: 'symbolIsGone'},
  renamed: {effect: 'breaking', reason: 'oldNameIsGone'},
  moved: {effect: 'unknown', reason: 'noRuleForMove'},
}

// Code in another file can name the symbol on the exported side only, so this rule wins over the
// rule of the change type.
const EFFECT_BY_EXPORT_CHANGE: Readonly<
  Record<NonNullable<SymbolChange['exportChange']>, EffectWithReason>
> = {
  gained: {effect: 'additive', reason: 'nowExported'},
  lost: {effect: 'breaking', reason: 'noLongerExported'},
}

const EFFECT_BY_FILE_SUBJECT: Readonly<
  Record<NarrativeNewOrDeletedFileEntry['subject'], EffectWithReason>
> = {
  newFile: {effect: 'additive', reason: 'fileIsNew'},
  deletedFile: {effect: 'breaking', reason: 'fileIsGone'},
}

// A class with the same declaration can still break its callers, because its members are the
// contract.
const CALLABLE_KINDS: ReadonlySet<SymbolKind> = new Set(['function', 'method', 'constructor'])

export interface PublicSurfaceSymbolRow extends NarrativeSymbolChangeEntry, EffectWithReason {}

export interface PublicSurfaceFileRow extends EffectWithReason {
  readonly subject: NarrativeNewOrDeletedFileEntry['subject']
  readonly file: NarrativeFile
  readonly exportedSymbolNames: readonly string[]
}

export type PublicSurfaceRow = PublicSurfaceSymbolRow | PublicSurfaceFileRow

export type MovesAndRenamesEntry = NarrativeSymbolChangeEntry | NarrativeMovedFileEntry

export interface InsideNewOrDeletedFileEntry {
  readonly subject: NarrativeNewOrDeletedFileEntry['subject']
  readonly file: NarrativeFile
  readonly unexportedSymbolCount: number
  readonly unmarkedSymbolCount: number
}

export type InsideFilesEntry = NarrativeSymbolChangeEntry | InsideNewOrDeletedFileEntry

export type NonCodeFileClass = Exclude<FileClass, 'code'>

export interface FileWithLineCounts {
  readonly file: NarrativeFile
  readonly changeType: ChangeTypes
  readonly addedLineCount: number
  readonly deletedLineCount: number
}

export interface NotAnalyzedFile {
  readonly file: NarrativeFile
  readonly reason: NoSymbolChangesReason
}

export interface NotAnalyzed {
  readonly files: readonly NotAnalyzedFile[]
  readonly pendingFileCount: number
  readonly failedFiles: readonly NarrativeFailedFile[]
}

export interface SemanticDiffLead {
  readonly fileCount: number
  readonly publicSurfaceRowCountByEffect: Readonly<Record<Effect, number>>
  readonly changedLineCountByFileClass: Readonly<Record<FileClass, number>>
}

export interface SemanticDiffPage {
  readonly lead: SemanticDiffLead
  // In EFFECT_ORDER, and inside an effect, in the order of the diff.
  readonly publicSurface: readonly PublicSurfaceRow[]
  readonly movesAndRenames: readonly MovesAndRenamesEntry[]
  readonly insideFiles: readonly InsideFilesEntry[]
  readonly testsDocsAndConfig: Readonly<Record<NonCodeFileClass, readonly FileWithLineCounts[]>>
  readonly notAnalyzed: NotAnalyzed
}

export interface BuildSemanticDiffPageParams {
  // One for each file diff, in the order of the diff.
  readonly fileDiffs: readonly SemanticDiffFileDiff[]
}

export function buildSemanticDiffPage({fileDiffs}: BuildSemanticDiffPageParams): SemanticDiffPage {
  const classifiedFileDiffs = fileDiffs.map((fileDiff) => ({
    fileDiff,
    fileClass: classifyFile(fileDiff.path),
  }))
  const listFileDiffsOfClass = (fileClass: FileClass) =>
    classifiedFileDiffs.flatMap((classified) =>
      classified.fileClass === fileClass ? [classified.fileDiff] : [],
    )
  const codeFileDiffs = listFileDiffsOfClass('code')
  const narrative = buildNarrative({fileDiffs: codeFileDiffs})
  const entries = listNarrativeEntries(narrative)
  const publicSurface = listPublicSurfaceRows({entries, codeFileDiffs})
  const countRows = (effect: Effect) => publicSurface.filter((row) => row.effect === effect).length
  const countChangedLines = (fileClass: FileClass) =>
    listFileDiffsOfClass(fileClass).reduce(
      (sum, {addedLineCount, deletedLineCount}) => sum + addedLineCount + deletedLineCount,
      0,
    )
  const listFilesWithLineCounts = (fileClass: NonCodeFileClass) =>
    listFileDiffsOfClass(fileClass).map(toFileWithLineCounts)
  return {
    lead: {
      fileCount: fileDiffs.length,
      publicSurfaceRowCountByEffect: {
        breaking: countRows('breaking'),
        unknown: countRows('unknown'),
        additive: countRows('additive'),
        compatible: countRows('compatible'),
      },
      changedLineCountByFileClass: {
        code: countChangedLines('code'),
        test: countChangedLines('test'),
        docs: countChangedLines('docs'),
        config: countChangedLines('config'),
      },
    },
    publicSurface,
    movesAndRenames: [...entries.renamedOnly, ...entries.movedOnly].filter(
      (entry) => !isExportedSymbolChange(entry),
    ),
    insideFiles: [...entries.otherSymbolChanges, ...listInsideNewOrDeletedFiles(codeFileDiffs)],
    testsDocsAndConfig: {
      test: listFilesWithLineCounts('test'),
      docs: listFilesWithLineCounts('docs'),
      config: listFilesWithLineCounts('config'),
    },
    notAnalyzed: {
      files: [
        ...entries.noSymbolChanges.map(({file, reason}) => ({file, reason})),
        ...[...entries.newFiles, ...entries.deletedFiles].flatMap(listNotAnalyzedFile),
      ],
      pendingFileCount: narrative.pendingFileCount,
      failedFiles: narrative.failedFiles,
    },
  }
}

type NarrativeEntries = {
  readonly [Name in NarrativeSectionName]: Extract<
    NarrativeSection,
    {readonly name: Name}
  >['entries']
}

const NO_NARRATIVE_ENTRIES: NarrativeEntries = {
  exportedChanges: [],
  renamedOnly: [],
  movedOnly: [],
  otherSymbolChanges: [],
  newFiles: [],
  deletedFiles: [],
  noSymbolChanges: [],
}

function listNarrativeEntries({sections}: Narrative): NarrativeEntries {
  return {
    ...NO_NARRATIVE_ENTRIES,
    ...Object.fromEntries(sections.map(({name, entries}) => [name, entries])),
  }
}

function isExportedSymbolChange(entry: MovesAndRenamesEntry): entry is NarrativeSymbolChangeEntry {
  return entry.subject === 'symbolChange' && entry.change.isExported === true
}

interface ListPublicSurfaceRowsParams {
  readonly entries: NarrativeEntries
  readonly codeFileDiffs: readonly NarrativeFileDiff[]
}

function listPublicSurfaceRows({
  entries,
  codeFileDiffs,
}: ListPublicSurfaceRowsParams): readonly PublicSurfaceRow[] {
  const symbolRows = [
    ...entries.exportedChanges,
    ...[...entries.renamedOnly, ...entries.movedOnly].filter(isExportedSymbolChange),
  ].map(({file, change, nestedChanges}): PublicSurfaceSymbolRow => {
    const {effect, reason} = findEffect(change)
    return {subject: 'symbolChange', file, change, nestedChanges, effect, reason}
  })
  const fileRows = [...entries.newFiles, ...entries.deletedFiles].flatMap(
    ({subject, file, symbols}): PublicSurfaceFileRow[] =>
      symbols.status === 'read' && symbols.exportedSymbolNames.length > 0
        ? [
            {
              subject,
              file,
              exportedSymbolNames: symbols.exportedSymbolNames,
              ...EFFECT_BY_FILE_SUBJECT[subject],
            },
          ]
        : [],
  )
  const rowByDiffItem = new Map<string | SymbolChange, PublicSurfaceRow>([
    ...symbolRows.map((row): [SymbolChange, PublicSurfaceRow] => [row.change, row]),
    ...fileRows.map((row): [string, PublicSurfaceRow] => [row.file.itemId, row]),
  ])
  return codeFileDiffs
    .flatMap((fileDiff) => [fileDiff.itemId, ...listReadChanges(fileDiff)])
    .flatMap((diffItem) => rowByDiffItem.get(diffItem) ?? [])
    .toSorted(
      (first, second) => EFFECT_ORDER.indexOf(first.effect) - EFFECT_ORDER.indexOf(second.effect),
    )
}

function findEffect(change: SymbolChange): EffectWithReason {
  if (change.exportChange !== undefined) {
    return EFFECT_BY_EXPORT_CHANGE[change.exportChange]
  }
  return change.type === 'modified'
    ? findCodeChangeEffect(change)
    : EFFECT_BY_CHANGE_TYPE[change.type]
}

function findCodeChangeEffect({
  kind,
  oldDeclaration,
  newDeclaration,
}: SymbolChange): EffectWithReason {
  if (oldDeclaration === undefined || newDeclaration === undefined) {
    return {effect: 'unknown', reason: 'codeChanged'}
  }
  if (oldDeclaration !== newDeclaration) {
    return {effect: 'unknown', reason: 'declarationChanged'}
  }
  return CALLABLE_KINDS.has(kind)
    ? {effect: 'compatible', reason: 'declarationIsSame'}
    : {effect: 'unknown', reason: 'codeChanged'}
}

const FILE_SUBJECT_BY_CHANGE_TYPE: Readonly<
  Partial<Record<ChangeTypes, NarrativeNewOrDeletedFileEntry['subject']>>
> = {new: 'newFile', deleted: 'deletedFile'}

function listInsideNewOrDeletedFiles(
  codeFileDiffs: readonly NarrativeFileDiff[],
): readonly InsideNewOrDeletedFileEntry[] {
  return codeFileDiffs.flatMap((fileDiff) => {
    const subject = FILE_SUBJECT_BY_CHANGE_TYPE[fileDiff.changeType]
    const changes = listReadChanges(fileDiff)
    const unexportedSymbolCount = changes.filter((change) => change.isExported === false).length
    const unmarkedSymbolCount = changes.filter((change) => change.isExported === undefined).length
    return subject !== undefined && unexportedSymbolCount + unmarkedSymbolCount > 0
      ? [{subject, file: toNarrativeFile(fileDiff), unexportedSymbolCount, unmarkedSymbolCount}]
      : []
  })
}

function listNotAnalyzedFile({file, symbols}: NarrativeNewOrDeletedFileEntry): NotAnalyzedFile[] {
  switch (symbols.status) {
    case 'noGrammar':
    case 'tooLarge':
      return [{file, reason: symbols.status}]
    case 'read':
      return symbols.symbolCount === 0 ? [{file, reason: 'noneFound'}] : []
    default:
      return []
  }
}

function listReadChanges({symbolDiffState}: NarrativeFileDiff): readonly SymbolChange[] {
  return symbolDiffState.status === 'read' ? symbolDiffState.diff.changes : []
}

function toFileWithLineCounts(fileDiff: SemanticDiffFileDiff): FileWithLineCounts {
  const {changeType, addedLineCount, deletedLineCount} = fileDiff
  return {file: toNarrativeFile(fileDiff), changeType, addedLineCount, deletedLineCount}
}

function toNarrativeFile({itemId, path, previousPath}: NarrativeFile): NarrativeFile {
  return previousPath === undefined ? {itemId, path} : {itemId, path, previousPath}
}
