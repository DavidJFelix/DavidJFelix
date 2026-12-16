import type {SymbolChange, SymbolRange} from '@/symbols/lib/code-symbol'
import {foldNestedChanges, type NarrativeFileDiff} from './narrative'

// Every one-line constant with the same value has the same body hash, so a pair whose names differ
// needs this many lines on each side.
const MIN_LINE_COUNT_WITH_NEW_NAME = 3

export interface CrossFileMoveSide {
  readonly fileDiff: NarrativeFileDiff
  readonly change: SymbolChange
}

export interface CrossFileMove {
  readonly deleted: CrossFileMoveSide
  readonly added: CrossFileMoveSide
}

export interface PairCrossFileMovesParams {
  // One for each file diff, in the order of the diff.
  readonly fileDiffs: readonly NarrativeFileDiff[]
}

// The engine reads one file at a time, so a symbol that moved to another file is a deleted change
// in one file diff and an added change in another. The moves are in the order of their added
// changes.
export function pairCrossFileMoves({
  fileDiffs,
}: PairCrossFileMovesParams): readonly CrossFileMove[] {
  const candidates = fileDiffs.flatMap(listCandidates)
  const moveByAddedChange = new Map(
    groupBy({items: candidates, keyOf: ({change}) => `${change.kind}:${change.bodyHash}`})
      .flatMap(pairGroup)
      .map((move) => [move.added.change, move]),
  )
  return candidates.flatMap(({change}) => moveByAddedChange.get(change) ?? [])
}

// A change inside an added or a deleted symbol moves with that symbol.
function listCandidates(fileDiff: NarrativeFileDiff): readonly CrossFileMoveSide[] {
  if (fileDiff.symbolDiffState.status !== 'read') {
    return []
  }
  const addedOrDeletedChanges = fileDiff.symbolDiffState.diff.changes.filter(
    ({type}) => type === 'added' || type === 'deleted',
  )
  return foldNestedChanges(addedOrDeletedChanges)
    .filter(({change}) => change.bodyHash !== undefined)
    .map(({change}) => ({fileDiff, change}))
}

function pairGroup(group: readonly CrossFileMoveSide[]): readonly CrossFileMove[] {
  const movesWithSameName = groupBy({items: group, keyOf: ({change}) => change.name}).flatMap(
    pairOnlyPartners,
  )
  const pairedSides = new Set(movesWithSameName.flatMap(({deleted, added}) => [deleted, added]))
  const unpairedSides = group.filter((side) => !pairedSides.has(side))
  return [...movesWithSameName, ...pairOnlyPartners(unpairedSides)]
}

// With two possible partners, a guess could put a false move on the page.
function pairOnlyPartners(sides: readonly CrossFileMoveSide[]): readonly CrossFileMove[] {
  const deletedSides = sides.filter(({change}) => change.type === 'deleted')
  const addedSides = sides.filter(({change}) => change.type === 'added')
  if (deletedSides.length !== 1 || addedSides.length !== 1) {
    return []
  }
  const move: CrossFileMove = {deleted: deletedSides[0], added: addedSides[0]}
  return isPossibleMove(move) ? [move] : []
}

// The engine already compared the symbols of one file.
function isPossibleMove({deleted, added}: CrossFileMove): boolean {
  if (deleted.fileDiff === added.fileDiff) {
    return false
  }
  const isSameName = deleted.change.name === added.change.name
  const shortestLineCount = Math.min(
    countLines(deleted.change.oldRange),
    countLines(added.change.newRange),
  )
  return isSameName || shortestLineCount >= MIN_LINE_COUNT_WITH_NEW_NAME
}

function countLines(range: SymbolRange | undefined): number {
  return range === undefined ? 0 : range.endLine - range.startLine + 1
}

interface GroupByParams<Item> {
  readonly items: readonly Item[]
  readonly keyOf: (item: Item) => string
}

function groupBy<Item>({items, keyOf}: GroupByParams<Item>): readonly (readonly Item[])[] {
  const groups = new Map<string, Item[]>()
  for (const item of items) {
    const key = keyOf(item)
    const group = groups.get(key)
    if (group === undefined) {
      groups.set(key, [item])
    } else {
      group.push(item)
    }
  }
  return [...groups.values()]
}
