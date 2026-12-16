import type {CodeViewItem} from '@pierre/diffs'
import {IconBraces} from '@pierre/icons'
import {type ReactNode, useMemo} from 'react'

import {css, cx} from 'styled-system/css'
import {useChromeThemeProps} from '@/diffs/components/hooks/use-chrome-theme-props'
import {isNullish} from '@/diffs/lib/nullish'
import {diffsChromeMapping} from '@/diffs/lib/theme/diffs-chrome-mapping'
import {buildSemanticDiffFileDiffs} from '@/semantic-diff/lib/semantic-diff-file-diffs'
import {buildSemanticDiffPage, type SemanticDiffPage} from '@/semantic-diff/lib/semantic-diff-page'
import type {SymbolSelection} from '@/symbols/components/symbol-changes-list'
import type {SymbolDiffsState} from '@/symbols/components/use-symbol-diffs'
import {SemanticDiffPageView} from './semantic-diff-page'

interface SemanticDiffViewProps {
  canReadSymbols: boolean
  isDiffStreaming: boolean
  items: readonly CodeViewItem<unknown>[]
  onSelectItem: (itemId: string) => void
  onSelectSymbol: (selection: SymbolSelection) => void
  symbolDiffs: Pick<SymbolDiffsState, 'entries' | 'retry'>
}

export function SemanticDiffView({
  canReadSymbols,
  isDiffStreaming,
  items,
  onSelectItem,
  onSelectSymbol,
  symbolDiffs,
}: SemanticDiffViewProps) {
  const {style: chromeStyle} = useChromeThemeProps(diffsChromeMapping)
  const themeChromeStyle = Object.keys(chromeStyle).length > 0 ? chromeStyle : undefined
  const page = useMemo(
    () =>
      buildSemanticDiffPage({
        fileDiffs: buildSemanticDiffFileDiffs({items, symbolDiffEntries: symbolDiffs.entries}),
      }),
    [items, symbolDiffs.entries],
  )
  return (
    // The whole pane scrolls, so the wheel works also beside the column. The grid gives the page
    // the height of the pane when it is shorter, so an empty state stays in the middle.
    <div
      className={cx(
        'cv-scrollbar',
        css({h: 'full', minH: '0', overflowY: 'auto', overscrollBehavior: 'contain'}),
        isNullish(themeChromeStyle) && css({bg: 'var(--diffs-sidebar-bg)'}),
      )}
      style={themeChromeStyle}
    >
      <div
        className={css({
          display: 'grid',
          w: 'full',
          maxW: '3xl',
          minH: 'full',
          mx: 'auto',
          px: {base: '1', md: '4'},
        })}
      >
        {canReadSymbols ? (
          <SemanticDiffBody
            isDiffStreaming={isDiffStreaming}
            onRetry={symbolDiffs.retry}
            onSelectItem={onSelectItem}
            onSelectSymbol={onSelectSymbol}
            page={page}
          />
        ) : (
          <EmptyState title="No symbols for this diff">
            Reading a diff by symbol needs both revisions of each file. This viewer can read them
            for GitHub diffs, and for Codeberg pull requests and commits.
          </EmptyState>
        )}
      </div>
    </div>
  )
}

interface SemanticDiffBodyProps {
  isDiffStreaming: boolean
  onRetry: () => void
  onSelectItem: (itemId: string) => void
  onSelectSymbol: (selection: SymbolSelection) => void
  page: SemanticDiffPage
}

function SemanticDiffBody({
  isDiffStreaming,
  onRetry,
  onSelectItem,
  onSelectSymbol,
  page,
}: SemanticDiffBodyProps) {
  const {fileCount} = page.lead
  const {pendingFileCount, failedFiles} = page.notAnalyzed
  const codeFileCount =
    fileCount - Object.values(page.testsDocsAndConfig).reduce((sum, {length}) => sum + length, 0)
  if (isDiffStreaming) {
    return (
      <EmptyState title="Loading the diff">
        <span aria-live="polite">The page shows when every file has loaded.</span>
      </EmptyState>
    )
  }
  if (fileCount === 0) {
    return <EmptyState title="No changed files">This diff changes no file.</EmptyState>
  }
  if (codeFileCount > 0 && pendingFileCount === codeFileCount) {
    return (
      <EmptyState title="Reading the changed code">
        <span aria-live="polite">
          Reading the symbols of {codeFileCount === 1 ? '1 file' : `${codeFileCount} files`}.
        </span>
      </EmptyState>
    )
  }
  if (codeFileCount > 0 && failedFiles.length === codeFileCount) {
    // GitHub's message says why the read failed, such as the anonymous rate limit.
    return (
      <EmptyState title="Could not read this diff">
        {failedFiles[0]?.message}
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
      </EmptyState>
    )
  }
  return (
    <SemanticDiffPageView
      onRetry={onRetry}
      onSelectItem={onSelectItem}
      onSelectSymbol={onSelectSymbol}
      page={page}
    />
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
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '2',
        px: '7',
        py: '6',
        textAlign: 'center',
        fontSize: 'sm',
        lineHeight: '[1.25rem]',
      })}
    >
      <IconBraces size={24} className={css({mb: '2'})} />
      <div className={css({display: 'flex', flexDirection: 'column', alignItems: 'center'})}>
        <strong className={css({fontWeight: 'medium'})}>{title}</strong>
        {children}
      </div>
    </div>
  )
}
