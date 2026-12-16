import type {CodeViewItem} from '@pierre/diffs'

import type {SymbolDiffEntry} from '@/symbols/state/symbol-diffs-store'
import type {NarrativeSymbolDiffState} from './narrative'
import type {SemanticDiffFileDiff} from './semantic-diff-page'

export interface BuildSemanticDiffFileDiffsParams {
  readonly items: readonly CodeViewItem<unknown>[]
  readonly symbolDiffEntries: readonly SymbolDiffEntry[]
}

export function buildSemanticDiffFileDiffs({
  items,
  symbolDiffEntries,
}: BuildSemanticDiffFileDiffsParams): readonly SemanticDiffFileDiff[] {
  const entryByItemId = new Map(symbolDiffEntries.map((entry) => [entry.itemId, entry]))
  return items.flatMap((item): SemanticDiffFileDiff[] => {
    if (item.type !== 'diff') {
      return []
    }
    const {name, prevName, type, hunks} = item.fileDiff
    return [
      {
        itemId: item.id,
        path: name,
        ...(prevName === undefined ? {} : {previousPath: prevName}),
        changeType: type,
        symbolDiffState: toSymbolDiffState(entryByItemId.get(item.id)),
        addedLineCount: hunks.reduce((sum, hunk) => sum + hunk.additionLines, 0),
        deletedLineCount: hunks.reduce((sum, hunk) => sum + hunk.deletionLines, 0),
      },
    ]
  })
}

function toSymbolDiffState(entry: SymbolDiffEntry | undefined): NarrativeSymbolDiffState {
  if (entry?.status === 'ready' && entry.diff !== undefined) {
    return {status: 'read', diff: entry.diff}
  }
  if (entry?.status === 'error') {
    return {status: 'failed', message: entry.error ?? 'The symbols of this file could not be read.'}
  }
  return {status: 'pending'}
}
