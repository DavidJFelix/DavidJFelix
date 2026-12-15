import {css, cx} from 'styled-system/css'
import {useChromeThemeProps} from '@/diffs/components/hooks/use-chrome-theme-props'
import {isNullish} from '@/diffs/lib/nullish'
import {diffsChromeMapping} from '@/diffs/lib/theme/diffs-chrome-mapping'
import {SymbolChangesList, type SymbolSelection} from '@/symbols/components/symbol-changes-list'
import type {SymbolDiffsState} from '@/symbols/components/use-symbol-diffs'

interface SemanticDiffViewProps {
  canReadSymbols: boolean
  onSelectItem: (itemId: string) => void
  onSelectSymbol: (selection: SymbolSelection) => void
  symbolDiffs: Pick<SymbolDiffsState, 'entries' | 'retry'>
}

// What the Semantic Diff tab shows. This first version lists the symbol changes of the whole diff.
export function SemanticDiffView({
  canReadSymbols,
  onSelectItem,
  onSelectSymbol,
  symbolDiffs,
}: SemanticDiffViewProps) {
  const {style: chromeStyle} = useChromeThemeProps(diffsChromeMapping)
  const themeChromeStyle = Object.keys(chromeStyle).length > 0 ? chromeStyle : undefined
  return (
    // The whole pane scrolls, so the wheel works also beside the column. The grid gives the list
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
          py: '3',
        })}
      >
        <SymbolChangesList
          entries={symbolDiffs.entries}
          onRetry={symbolDiffs.retry}
          onSelectItem={onSelectItem}
          onSelectSymbol={onSelectSymbol}
          supported={canReadSymbols}
        />
      </div>
    </div>
  )
}
