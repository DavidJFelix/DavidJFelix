import {IconBraces} from '@pierre/icons'
import {memo, type ReactNode, useCallback, useMemo} from 'react'

import {css, cx} from 'styled-system/css'
import {isNullish} from '@/diffs/lib/nullish'
import {CHANGE_ORDER, CHANGE_STYLES, KIND_LABELS} from '@/symbols/lib/change-presentation'
import type {SymbolChange} from '@/symbols/lib/code-symbol'
import {SequenceEditRows} from './sequence-edit-rows'
import type {SymbolDiffEntry} from './use-symbol-diffs'

const EXPORT_CHANGE_NOTES: Record<NonNullable<SymbolChange['exportChange']>, string> = {
  gained: 'now exported',
  lost: 'no longer exported',
}

export interface SymbolSelection {
  itemId: string
  lineNumber: number
  side: 'additions' | 'deletions'
}

interface SymbolChangesListProps {
  entries: readonly SymbolDiffEntry[]
  onRetry?: () => void
  onSelectItem?: (itemId: string) => void
  onSelectSymbol?: (selection: SymbolSelection) => void
  // False for diff sources this cannot read at all: a Codeberg compare, and the
  // hosts that are not GitHub or Codeberg.
  supported: boolean
}

export const SymbolChangesList = memo(function SymbolChangesList({
  entries,
  onRetry,
  onSelectItem,
  onSelectSymbol,
  supported,
}: SymbolChangesListProps) {
  const sections = useMemo(
    () => entries.filter((entry) => (entry.diff?.changes.length ?? 0) > 0),
    [entries],
  )

  if (!supported) {
    return (
      <EmptyState title="No symbols for this diff">
        <p>
          Reading a diff by symbol needs both revisions of each file. This viewer can read them for
          GitHub diffs, and for Codeberg pull requests and commits.
        </p>
      </EmptyState>
    )
  }

  const pendingCount = entries.filter(
    (entry) => entry.status === 'pending' || entry.status === 'loading',
  ).length
  const notRead = findNotRead(entries)
  const failed = notRead.filter((entry) => entry.status === 'error')

  if (sections.length === 0 && pendingCount === 0) {
    // GitHub's own message is the useful one here: it says whether the repo was
    // unreachable or the anonymous rate limit ran out, and signing in fixes both.
    if (entries.length > 0 && failed.length === entries.length) {
      return (
        <EmptyState title="Could not read this diff">
          <p>{failed[0]?.error}</p>
          {!isNullish(onRetry) && <RetryButton onRetry={onRetry} />}
        </EmptyState>
      )
    }
    return notRead.length === 0 ? (
      <EmptyState title="No symbol changes">
        <p>Nothing in this diff changed a function, class, or key that can be named.</p>
      </EmptyState>
    ) : (
      <EmptyState title="No symbol changes in the files that were read">
        <NotReadNote entries={entries} onRetry={onRetry} />
      </EmptyState>
    )
  }

  return (
    <SymbolSections
      entries={entries}
      onRetry={onRetry}
      onSelectItem={onSelectItem}
      onSelectSymbol={onSelectSymbol}
      pendingCount={pendingCount}
      sections={sections}
    />
  )
})

interface SymbolSectionsProps {
  entries: readonly SymbolDiffEntry[]
  onRetry?: () => void
  onSelectItem?: (itemId: string) => void
  onSelectSymbol?: (selection: SymbolSelection) => void
  pendingCount: number
  sections: readonly SymbolDiffEntry[]
}

function SymbolSections({
  entries,
  onRetry,
  onSelectItem,
  onSelectSymbol,
  pendingCount,
  sections,
}: SymbolSectionsProps) {
  return (
    <div
      className={cx(
        'cv-mini-scrollbar',
        css({
          h: 'full',
          minH: '0',
          overflow: 'auto',
          overscrollBehavior: 'contain',
          pl: '3',
          pb: '3',
          pr: '[max(0px, calc(12px - var(--cv-mini-gutter-vertical)))]',
        }),
      )}
    >
      <ChangeSummary sections={sections} />
      {sections.map((entry) => (
        <FileSection
          key={entry.itemId}
          entry={entry}
          onSelectItem={onSelectItem}
          onSelectSymbol={onSelectSymbol}
        />
      ))}
      {pendingCount > 0 && (
        <p aria-live="polite" className={MUTED_LINE}>
          Reading {pendingCount} more {pendingCount === 1 ? 'file' : 'files'}...
        </p>
      )}
      <NotReadNote entries={entries} onRetry={onRetry} />
    </div>
  )
}

const MUTED_LINE = css({
  color: 'diffs.muted.foreground',
  px: '3',
  py: '2',
  fontSize: 'xs',
  lineHeight: '[1rem]',
})

// A file with no grammar (language null) is not in this list: the tab never
// reads such files, and that is a known limit.
function findNotRead(entries: readonly SymbolDiffEntry[]): readonly SymbolDiffEntry[] {
  return entries.filter((entry) => entry.status === 'error' || entry.diff?.skipped === 'too-large')
}

interface NotReadNoteProps {
  entries: readonly SymbolDiffEntry[]
  onRetry?: () => void
}

// One closed line, so a diff with many skipped files stays quiet until the
// reader opens it.
function NotReadNote({entries, onRetry}: NotReadNoteProps) {
  const files = findNotRead(entries)
  if (files.length === 0) {
    return null
  }
  const canRetry = files.some((entry) => entry.status === 'error')
  return (
    <details className={cx(MUTED_LINE, css({textAlign: 'left'}))}>
      <summary
        className={css({
          cursor: 'pointer',
          rounded: 'sm',
          outline: 'none',
          _hover: {color: 'diffs.foreground'},
          _focusVisible: {boxShadow: '[0 0 0 2px var(--ring)]'},
        })}
      >
        {files.length} {files.length === 1 ? 'file' : 'files'} not read
      </summary>
      <ul className={css({display: 'flex', flexDirection: 'column', gap: '1', pt: '2'})}>
        {files.map((entry) => (
          <li key={entry.itemId} className={css({wordBreak: 'break-all'})}>
            <span className={css({color: 'diffs.foreground'})}>{entry.name}</span>:{' '}
            {entry.status === 'error' ? entry.error : 'too large'}
          </li>
        ))}
      </ul>
      {canRetry && !isNullish(onRetry) && <RetryButton onRetry={onRetry} />}
    </details>
  )
}

function RetryButton({onRetry}: {onRetry: () => void}) {
  return (
    <button
      type="button"
      className={css({
        mt: '2',
        cursor: 'pointer',
        rounded: 'sm',
        fontWeight: 'medium',
        textDecoration: 'underline',
        outline: 'none',
        _hover: {color: 'diffs.foreground'},
        _focusVisible: {boxShadow: '[0 0 0 2px var(--ring)]'},
      })}
      onClick={onRetry}
    >
      Retry
    </button>
  )
}

// Totals across the whole diff, in the same colors and words the rows use, so
// it reads as a legend as much as a count.
function ChangeSummary({sections}: {sections: readonly SymbolDiffEntry[]}) {
  const changes = sections.flatMap((entry) => entry.diff?.changes ?? [])
  const buckets = CHANGE_ORDER.map((type) => ({
    type,
    count: changes.filter((change) => change.type === type).length,
  })).filter((bucket) => bucket.count > 0)

  return (
    <p
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        gap: '2',
        px: '3',
        pt: '2',
        fontSize: 'xs',
        lineHeight: '[1rem]',
      })}
    >
      {buckets.map(({type, count}) => (
        <span key={type} style={{color: CHANGE_STYLES[type].color}}>
          {count} {CHANGE_STYLES[type].label}
        </span>
      ))}
    </p>
  )
}

interface FileSectionProps {
  entry: SymbolDiffEntry
  onSelectItem?: (itemId: string) => void
  onSelectSymbol?: (selection: SymbolSelection) => void
}

// Results stream in one file at a time. The memo stops each result from drawing
// every earlier file again, but only while an unchanged file gets the same entry
// object and the same callbacks.
const FileSection = memo(function FileSection({
  entry,
  onSelectItem,
  onSelectSymbol,
}: FileSectionProps) {
  const changes = entry.diff?.changes ?? []
  const {itemId} = entry
  const handleClick = useCallback(() => onSelectItem?.(itemId), [onSelectItem, itemId])
  return (
    <section>
      <button
        type="button"
        disabled={isNullish(onSelectItem)}
        className={css({
          color: 'diffs.muted.foreground',
          _hover: {color: 'diffs.foreground'},
          _disabled: {cursor: 'default', _hover: {color: 'diffs.muted.foreground'}},
          display: 'block',
          w: 'full',
          cursor: 'pointer',
          p: '3',
          pb: '2',
          textAlign: 'left',
          fontSize: 'sm',
          lineHeight: '[1.25rem]',
          fontWeight: 'medium',
          wordBreak: 'break-all',
          outline: 'none',
          _focusVisible: {boxShadow: '[0 0 0 2px var(--ring)]'},
        })}
        onClick={handleClick}
      >
        {entry.name}
      </button>
      <div
        className={css({
          rounded: 'diffs.lg',
          borderWidth: '1px',
          borderColor: 'var(--diffs-card-border, rgb(0 0 0 / 0.1))',
          overflow: 'hidden',
          _dark: {borderColor: 'var(--diffs-card-border, rgb(255 255 255 / 0.15))'},
        })}
      >
        {changes.map((change) => (
          <SymbolRow
            key={`${change.type}:${change.kind}:${change.qualifiedName}`}
            change={change}
            itemId={entry.itemId}
            onSelectSymbol={onSelectSymbol}
          />
        ))}
      </div>
    </section>
  )
})

interface SymbolRowProps {
  change: SymbolChange
  itemId: string
  onSelectSymbol?: (selection: SymbolSelection) => void
}

function SymbolRow({change, itemId, onSelectSymbol}: SymbolRowProps) {
  const style = CHANGE_STYLES[change.type]
  // A deleted symbol only exists on the left; everything else is anchored to
  // where it now lives.
  const side = change.type === 'deleted' ? 'deletions' : 'additions'
  const lineNumber =
    change.type === 'deleted' ? change.oldRange?.startLine : change.newRange?.startLine
  const handleClick = useCallback(() => {
    if (lineNumber !== undefined) {
      onSelectSymbol?.({itemId, lineNumber, side})
    }
  }, [onSelectSymbol, itemId, lineNumber, side])

  return (
    // The border and background live on the wrapper so element-edit rows can be
    // buttons of their own -- a button cannot nest inside a button.
    <div
      className={css({
        borderBottomWidth: '1px',
        borderColor: 'var(--diffs-card-border, rgb(0 0 0 / 0.1))',
        bg: 'var(--diffs-card-bg, var(--card))',
        _last: {borderBottomWidth: '0'},
        _dark: {borderColor: 'var(--diffs-card-border, rgb(255 255 255 / 0.15))'},
      })}
    >
      <button
        type="button"
        disabled={isNullish(onSelectSymbol) || lineNumber === undefined}
        title={`${style.label} ${KIND_LABELS[change.kind]} ${change.qualifiedName}`}
        className={css({
          display: 'flex',
          w: 'full',
          cursor: 'pointer',
          alignItems: 'baseline',
          gap: '2',
          px: '3',
          py: '2',
          textAlign: 'left',
          fontSize: 'sm',
          lineHeight: '[1.25rem]',
          outline: 'none',
          _hover: {bg: 'var(--diffs-card-hover-bg, rgb(0 0 0 / 0.04))'},
          _disabled: {cursor: 'default', _hover: {bg: 'transparent'}},
          _focusVisible: {boxShadow: '[inset 0 0 0 2px var(--ring)]'},
        })}
        onClick={handleClick}
      >
        <span
          aria-hidden="true"
          className={css({
            w: '3',
            flexShrink: '0',
            textAlign: 'center',
            fontFamily: 'diffs.mono',
            fontSize: 'xs',
            lineHeight: '[1rem]',
            fontWeight: 'semibold',
          })}
          style={{color: style.color}}
        >
          {style.sigil}
        </span>
        <span className={css({display: 'flex', minW: '0', flexDirection: 'column', gap: '0.5'})}>
          <span
            className={css({
              fontFamily: 'diffs.mono',
              fontSize: 'xs',
              lineHeight: '[1rem]',
              wordBreak: 'break-all',
            })}
          >
            <span className={css({srOnly: true})}>{style.label} </span>
            {change.qualifiedName}
          </span>
          {/* Spelled out rather than left to the sigil: one letter in a colored
              column is fine for scanning, but it cannot be the only place the
              change type is stated. */}
          <span
            className={css({
              color: 'diffs.muted.foreground',
              fontSize: 'xs',
              lineHeight: '[1rem]',
            })}
          >
            <span style={{color: style.color}}>{style.label}</span> {KIND_LABELS[change.kind]}
            {!isNullish(change.previousQualifiedName) && ` · was ${change.previousQualifiedName}`}
            {change.bodyChanged === true && ' · body edited'}
            {!isNullish(change.detail) &&
              ` · ${change.detail.lengthBefore} → ${change.detail.lengthAfter} ${change.detail.item === 'overload' ? 'overloads' : 'elements'}`}
            {!isNullish(change.exportChange) && ` · ${EXPORT_CHANGE_NOTES[change.exportChange]}`}
          </span>
        </span>
      </button>
      {!isNullish(change.detail) && change.detail.edits.length > 0 && (
        <SequenceEditRows
          edits={change.detail.edits}
          itemId={itemId}
          onSelectSymbol={onSelectSymbol}
        />
      )}
    </div>
  )
}

interface EmptyStateProps {
  children: ReactNode
  title: string
}

function EmptyState({children, title}: EmptyStateProps) {
  return (
    <div
      className={css({
        color: 'diffs.muted.foreground',
        display: 'flex',
        h: 'full',
        minH: '0',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '2',
        px: '7',
        textAlign: 'center',
        fontSize: 'sm',
        lineHeight: '[1.25rem]',
      })}
    >
      <IconBraces size={24} className={css({mb: '2'})} />
      <div className={css({display: 'flex', flexDirection: 'column'})}>
        <strong className={css({fontWeight: 'medium'})}>{title}</strong>
        {children}
      </div>
    </div>
  )
}
