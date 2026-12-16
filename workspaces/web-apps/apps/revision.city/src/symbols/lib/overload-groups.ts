import type {CodeSymbol, SequenceEdit, SymbolChange, SymbolKind} from './code-symbol'
import {exportChangeOf, exportMarkOf} from './code-symbol'
import {alignByHash} from './sequence-alignment'

// Languages that try overloads in source order and take the first match:
// TypeScript overload signatures and Python `@overload` stubs. In Java and C++
// the compiler takes the best match wherever it sits, so the order tells a
// reviewer nothing.
const ORDER_SENSITIVE_LANGUAGES: ReadonlySet<string> = new Set(['typescript', 'tsx', 'python'])

const OVERLOAD_KINDS: ReadonlySet<SymbolKind> = new Set(['function', 'method'])

const OVERLOAD_DECORATOR = /^@(?:typing\.)?overload\b/

// The last line of a symbol with a body. A signature that returns an object
// type also matches, and then stays out of its group.
const BLOCK_CLOSING = /\}$/

export interface GroupOverloadChangesParams {
  languageId: string
  oldSymbols: readonly CodeSymbol[]
  newSymbols: readonly CodeSymbol[]
  oldSource: string
  newSource: string
  changes: readonly SymbolChange[]
}

// When the order or the set of an overload group changes, the rows of its
// members become one row for the group. Its edits list the overloads that were
// removed and added, a moved one as both, and each added one names the kept
// overloads that it now comes before. An overload edited in place, with the
// order unchanged, keeps its own row. The rows of overloads whose only change
// is their export also become one row.
export function groupOverloadChanges({
  languageId,
  oldSymbols,
  newSymbols,
  oldSource,
  newSource,
  changes,
}: GroupOverloadChangesParams): readonly SymbolChange[] {
  if (!ORDER_SENSITIVE_LANGUAGES.has(languageId)) {
    return changes
  }
  const oldLines = oldSource.split('\n')
  const newLines = newSource.split('\n')
  const groups = collectGroups({languageId, oldSymbols, newSymbols, oldLines, newLines})
  const rows: SymbolChange[] = []
  const replacedOld = new Set<string>()
  const replacedNew = new Set<string>()
  for (const group of groups.values()) {
    const row = createGroupRow({group, oldLines, newLines})
    if (row === undefined || (row.detail === undefined && !hasMemberRows({group, changes}))) {
      continue
    }
    rows.push(row)
    for (const symbol of group.old) {
      replacedOld.add(memberKey(symbol))
    }
    for (const symbol of group.new) {
      replacedNew.add(memberKey(symbol))
    }
  }
  if (rows.length === 0) {
    return changes
  }
  const kept = changes.filter((change) => {
    const key = `${change.kind}\0${change.qualifiedName}`
    if (change.type === 'deleted') {
      return !replacedOld.has(key)
    }
    return !(change.type === 'added' || change.type === 'modified') || !replacedNew.has(key)
  })
  return [...kept, ...rows]
}

interface OverloadGroup {
  old: CodeSymbol[]
  new: CodeSymbol[]
}

interface CollectGroupsParams {
  languageId: string
  oldSymbols: readonly CodeSymbol[]
  newSymbols: readonly CodeSymbol[]
  oldLines: readonly string[]
  newLines: readonly string[]
}

// A group holds the overload signatures of one name. The implementation that
// follows them is not tried by a call, so it stays out of the group and keeps
// its own row.
function collectGroups({
  languageId,
  oldSymbols,
  newSymbols,
  oldLines,
  newLines,
}: CollectGroupsParams): Map<string, OverloadGroup> {
  const groups = new Map<string, OverloadGroup>()
  const add = (symbol: CodeSymbol, side: 'old' | 'new'): void => {
    const lines = side === 'old' ? oldLines : newLines
    if (!OVERLOAD_KINDS.has(symbol.kind) || !isSignature({languageId, symbol, lines})) {
      return
    }
    const key = `${symbol.kind}\0${symbol.basePath}`
    const group = groups.get(key) ?? {old: [], new: []}
    group[side].push(symbol)
    groups.set(key, group)
  }
  for (const symbol of oldSymbols) {
    add(symbol, 'old')
  }
  for (const symbol of newSymbols) {
    add(symbol, 'new')
  }
  return groups
}

interface CreateGroupRowParams {
  group: OverloadGroup
  oldLines: readonly string[]
  newLines: readonly string[]
}

function createGroupRow({
  group,
  oldLines,
  newLines,
}: CreateGroupRowParams): SymbolChange | undefined {
  const {old, new: next} = group
  if (old.length === 0 || next.length === 0 || Math.max(old.length, next.length) < 2) {
    return undefined
  }
  const pairs = alignByHash(
    old.map((symbol) => symbol.contentHash),
    next.map((symbol) => symbol.contentHash),
  )
  const oldToNew = new Map(pairs.map(([left, right]) => [left, right]))
  const pairedNew = new Set(pairs.map(([, right]) => right))
  const deleted = old.flatMap((_, index) => (oldToNew.has(index) ? [] : [index]))
  const inserted = next.flatMap((_, index) => (pairedNew.has(index) ? [] : [index]))
  const first = next[0]
  const row: SymbolChange = {
    type: 'modified',
    kind: first.kind,
    name: first.name,
    qualifiedName: first.basePath,
    oldRange: spanOf(old),
    newRange: spanOf(next),
    ...exportMarkOf([...old, ...next]),
    ...exportChangeOf({oldSymbols: old, newSymbols: next}),
  }
  if (isSameOrder({deleted, inserted})) {
    return deleted.length === 0 && row.exportChange !== undefined ? row : undefined
  }

  const edits: SequenceEdit[] = [
    ...deleted.map((index) => ({
      type: 'deleted' as const,
      index,
      preview: previewOf(old[index], oldLines),
      range: old[index].range,
    })),
    ...inserted.map((index): SequenceEdit => {
      const edit: SequenceEdit = {
        type: 'inserted',
        index,
        preview: previewOf(next[index], newLines),
        range: next[index].range,
      }
      const aheadOf = nowBefore({index, group, pairs, deleted})
      return aheadOf.length === 0
        ? edit
        : Object.assign(edit, {aheadOf: aheadOf.map((at) => previewOf(next[at], newLines))})
    }),
  ]
  return {
    ...row,
    detail: {lengthBefore: old.length, lengthAfter: next.length, item: 'overload', edits},
  }
}

interface HasMemberRowsParams {
  group: OverloadGroup
  changes: readonly SymbolChange[]
}

// An overload whose export changed only with its class has no row, so its
// group gets none either.
function hasMemberRows({group, changes}: HasMemberRowsParams): boolean {
  const keys = new Set(group.new.map(memberKey))
  return changes.some(
    (change) => change.type === 'modified' && keys.has(`${change.kind}\0${change.qualifiedName}`),
  )
}

interface IsSameOrderParams {
  deleted: readonly number[]
  inserted: readonly number[]
}

// Overloads edited in place leave the same positions unpaired on both sides.
function isSameOrder({deleted, inserted}: IsSameOrderParams): boolean {
  return deleted.length === inserted.length && deleted.every((index, at) => inserted[at] === index)
}

interface NowBeforeParams {
  index: number
  group: OverloadGroup
  pairs: ReadonlyArray<readonly [number, number]>
  deleted: readonly number[]
}

// The kept overloads that an added overload now comes before and did not come
// before in the old order. A moved overload has its text among the removed
// ones, at its old position; a new one had no old position.
function nowBefore({index, group, pairs, deleted}: NowBeforeParams): number[] {
  const hash = group.new[index].contentHash
  const oldIndex = deleted.find((at) => group.old[at].contentHash === hash) ?? group.old.length
  return pairs.flatMap(([left, right]) => (right > index && left < oldIndex ? [right] : []))
}

interface IsSignatureParams {
  languageId: string
  symbol: CodeSymbol
  lines: readonly string[]
}

// A Python overload carries `@overload`. A TypeScript overload has no body, so
// its last line does not close a block.
function isSignature({languageId, symbol, lines}: IsSignatureParams): boolean {
  const symbolLines = linesOf(symbol, lines)
  if (languageId === 'python') {
    return symbolLines.some((text) => OVERLOAD_DECORATOR.test(text))
  }
  return !BLOCK_CLOSING.test(symbolLines.at(-1) ?? '')
}

// The overload's head on one line, without decorators: the lines up to the
// one that closes the parameter list. A Python stub shows its `def` line, and
// a signature over several lines shows its parameters.
function previewOf(symbol: CodeSymbol, lines: readonly string[]): string {
  const code = linesOf(symbol, lines).filter((text) => !text.startsWith('@'))
  let depth = 0
  const end = code.findIndex((text) => {
    depth += countOf(text, '(') - countOf(text, ')')
    return depth <= 0
  })
  return code
    .slice(0, end + 1)
    .join(' ')
    .replaceAll(/\(\s+/g, '(')
    .replaceAll(/,?\s+\)/g, ')')
}

function countOf(text: string, character: string): number {
  return text.split(character).length - 1
}

function linesOf(symbol: CodeSymbol, lines: readonly string[]): string[] {
  return lines.slice(symbol.range.startLine - 1, symbol.range.endLine).map((text) => text.trim())
}

function spanOf(symbols: readonly CodeSymbol[]): {startLine: number; endLine: number} {
  return {
    startLine: Math.min(...symbols.map((symbol) => symbol.range.startLine)),
    endLine: Math.max(...symbols.map((symbol) => symbol.range.endLine)),
  }
}

function memberKey(symbol: CodeSymbol): string {
  return `${symbol.kind}\0${symbol.qualifiedName}`
}
