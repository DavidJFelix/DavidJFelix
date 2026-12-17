import {Collapsible} from '@ark-ui/react/collapsible'
import {FileDiff, type FileDiffOptions} from '@pierre/diffs/react'
import {createContext, useContext, useMemo} from 'react'

import {css} from 'styled-system/css'
import {type SymbolRowDiff, sliceSymbolRowDiff} from '@/semantic-diff/lib/symbol-row-diffs'
import type {SymbolChange} from '@/symbols/lib/code-symbol'
import {LineCounts} from './line-counts'

export interface SymbolRowDiffs {
  readonly rowDiffByChange: ReadonlyMap<SymbolChange, SymbolRowDiff>
  readonly fileDiffOptions: FileDiffOptions<undefined, undefined>
  readonly hasWorkerPoolFailed: boolean
}

const NO_ROW_DIFFS: SymbolRowDiffs = {
  rowDiffByChange: new Map(),
  fileDiffOptions: {},
  hasWorkerPoolFailed: false,
}

export const SymbolRowDiffsContext = createContext<SymbolRowDiffs>(NO_ROW_DIFFS)

// The row button covers the whole row: a positioned disclosure stays above it.
const DISCLOSURE_CLASS = css({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'start',
  gap: '2',
  minW: '0',
})

const TRIGGER_CLASS = css({
  display: 'inline-flex',
  alignItems: 'baseline',
  gap: '2',
  cursor: 'pointer',
  rounded: 'sm',
  color: 'diffs.muted.foreground',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
  fontWeight: 'medium',
  outline: 'none',
  _hover: {color: 'diffs.foreground'},
  _focusVisible: {boxShadow: '[0 0 0 2px var(--ring)]'},
})

const TRIGGER_WORDS_CLASS = css({textDecoration: 'underline', textUnderlineOffset: '[0.2em]'})

const CONTENT_CLASS = css({alignSelf: 'stretch', minW: '0'})

const DIFF_CLASS = css({
  display: 'block',
  overflow: 'clip',
  rounded: 'diffs.md',
  borderWidth: '1px',
  borderColor: 'var(--diffs-card-border, rgb(0 0 0 / 0.1))',
  _dark: {borderColor: 'var(--diffs-card-border, rgb(255 255 255 / 0.15))'},
})

interface SymbolRowDiffDisclosureProps {
  change: SymbolChange
}

export function SymbolRowDiffDisclosure({change}: SymbolRowDiffDisclosureProps) {
  const {rowDiffByChange} = useContext(SymbolRowDiffsContext)
  const rowDiff = rowDiffByChange.get(change)
  if (rowDiff === undefined) {
    return null
  }
  // A later symbol read can move a row in or out of the rows that open at first. The key mounts the
  // disclosure again, because `defaultOpen` applies only at mount.
  return (
    <Collapsible.Root
      key={rowDiff.isOpenAtFirst ? 'open-at-first' : 'folded-at-first'}
      lazyMount
      className={DISCLOSURE_CLASS}
      defaultOpen={rowDiff.isOpenAtFirst}
    >
      <Collapsible.Trigger className={TRIGGER_CLASS}>
        <span className={TRIGGER_WORDS_CLASS}>
          <Collapsible.Context>
            {({open}) => (open ? 'Hide the diff' : 'Show the diff')}
          </Collapsible.Context>
        </span>{' '}
        <LineCounts
          addedLineCount={rowDiff.addedLineCount}
          deletedLineCount={rowDiff.deletedLineCount}
        />
      </Collapsible.Trigger>
      <Collapsible.Content className={CONTENT_CLASS}>
        <SymbolRowFileDiff rowDiff={rowDiff} />
      </Collapsible.Content>
    </Collapsible.Root>
  )
}

function SymbolRowFileDiff({rowDiff}: {rowDiff: SymbolRowDiff}) {
  const {fileDiffOptions, hasWorkerPoolFailed} = useContext(SymbolRowDiffsContext)
  const slice = useMemo(() => sliceSymbolRowDiff(rowDiff), [rowDiff])
  if (slice === undefined) {
    return null
  }
  return (
    <FileDiff
      className={DIFF_CLASS}
      disableWorkerPool={hasWorkerPoolFailed}
      fileDiff={slice}
      options={fileDiffOptions}
    />
  )
}
