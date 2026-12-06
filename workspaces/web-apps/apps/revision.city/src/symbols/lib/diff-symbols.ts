import type {SymbolChange, SymbolDiff, SymbolDiffSummary} from './code-symbol'
import {extractSymbols} from './extract-symbols'
import {detectLanguage} from './language-registry'
import {matchSymbols} from './match-symbols'
import {groupOverloadChanges} from './overload-groups'

// Report order: the buckets a reviewer scans first, and within a bucket the
// order the symbols appear in the new file.
const CHANGE_TYPE_ORDER: Record<SymbolChange['type'], number> = {
  added: 0,
  modified: 1,
  renamed: 2,
  moved: 3,
  deleted: 4,
}

export interface DiffSymbolsParams {
  path: string
  oldSource: string
  newSource: string
}

// Symbol-level diff of one file. If no symbol changed, for example after a
// formatting pass or a comment edit, the change list is empty and the language
// is still named. A side too large to extract also gives the empty list.
export async function diffSymbols({
  path,
  oldSource,
  newSource,
}: DiffSymbolsParams): Promise<SymbolDiff> {
  const language = detectLanguage(path)
  if (language === undefined) {
    return {path, language: null, changes: [], summary: createSummary([])}
  }

  const parser = await language.loadParser()
  const oldExtraction = extractSymbols({source: oldSource, parser})
  const newExtraction = extractSymbols({source: newSource, parser})

  if (oldExtraction.tooLarge || newExtraction.tooLarge) {
    return createTooLargeSymbolDiff(path)
  }

  const changes = groupOverloadChanges({
    languageId: language.id,
    oldSymbols: oldExtraction.symbols,
    newSymbols: newExtraction.symbols,
    oldSource,
    newSource,
    changes: matchSymbols({oldSymbols: oldExtraction.symbols, newSymbols: newExtraction.symbols}),
  }).toSorted(compareChanges)
  return {path, language: language.id, changes, summary: createSummary(changes)}
}

// The result for a file too large to diff: the language is named, the change
// list is empty, and `skipped` tells the reader that the file was not diffed.
export function createTooLargeSymbolDiff(path: string): SymbolDiff {
  return {
    path,
    language: detectLanguage(path)?.id ?? null,
    changes: [],
    summary: createSummary([]),
    skipped: 'too-large',
  }
}

function compareChanges(left: SymbolChange, right: SymbolChange): number {
  const byType = CHANGE_TYPE_ORDER[left.type] - CHANGE_TYPE_ORDER[right.type]
  if (byType !== 0) {
    return byType
  }
  const leftLine = left.newRange?.startLine ?? left.oldRange?.startLine ?? 0
  const rightLine = right.newRange?.startLine ?? right.oldRange?.startLine ?? 0
  return leftLine - rightLine
}

function createSummary(changes: readonly SymbolChange[]): SymbolDiffSummary {
  return {
    added: countOf(changes, 'added'),
    deleted: countOf(changes, 'deleted'),
    modified: countOf(changes, 'modified'),
    moved: countOf(changes, 'moved'),
    renamed: countOf(changes, 'renamed'),
  }
}

function countOf(changes: readonly SymbolChange[], type: SymbolChange['type']): number {
  return changes.filter((change) => change.type === type).length
}
