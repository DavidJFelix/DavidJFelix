import {Tabs, useTabsContext} from '@ark-ui/react/tabs'
import {type ReactNode, useCallback} from 'react'

import {css, cx} from 'styled-system/css'
import {isNullish} from '@/diffs/lib/nullish'
import {diffsChromeMapping} from '@/diffs/lib/theme/diffs-chrome-mapping'
import type {DiffView} from '@/diffs/state/diff-view-store'
import {useChromeThemeProps} from './hooks/use-chrome-theme-props'

const DIFF_VIEW_TABS: readonly {label: string; view: DiffView}[] = [
  {label: 'Full Diff', view: 'full'},
  {label: 'Semantic Diff', view: 'semantic'},
]

const TAB_LIST_CLASS = css({
  gridArea: 'tabs',
  display: 'flex',
  alignItems: 'stretch',
  gap: {base: '5', md: '4'},
  h: {base: '9', md: '7'},
  px: {base: '4', md: '3'},
  borderBottomWidth: '1px',
  borderColor: 'var(--border-opaque)',
})

// The selected tab has the full text color and a line under it, so the color is not the only
// difference.
const TAB_CLASS = css({
  display: 'inline-flex',
  alignItems: 'center',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  color: 'diffs.muted.foreground',
  fontSize: {base: 'sm', md: 'xs'},
  lineHeight: '[1rem]',
  fontWeight: 'medium',
  outline: 'none',
  transition: '[color 150ms cubic-bezier(0.4, 0, 0.2, 1)]',
  _hover: {color: 'diffs.foreground'},
  _selected: {color: 'diffs.foreground', boxShadow: '[inset 0 -2px 0 currentColor]'},
  _focusVisible: {
    rounded: 'diffs.sm',
    outline: '[2px solid]',
    outlineColor: 'currentColor !important',
    outlineOffset: '[-2px]',
  },
})

// CodeView measures its files, and a box with `display: none` has no size. So the panel that is
// not selected keeps its box under the selected panel: `visibility: hidden` takes it off the screen,
// and `inert` takes it out of the focus order and the accessibility tree.
const PANEL_CLASS = css({
  gridArea: 'viewer',
  display: 'flex',
  minH: '0',
  minW: '0',
  flexDirection: 'column',
  visibility: 'hidden',
  outline: 'none',
  _selected: {visibility: 'visible'},
  _focusVisible: {
    outline: '[2px solid]',
    outlineColor: 'var(--ring) !important',
    outlineOffset: '[-2px]',
  },
})

interface DiffViewTabsProps {
  activeView: DiffView
  children: ReactNode
  onViewOpened: (view: DiffView) => void
}

// The Full Diff and Semantic Diff tabs over the viewer. The root has no box, so the tab list and
// the panels are items of the diff window grid.
export function DiffViewTabs({activeView, children, onViewOpened}: DiffViewTabsProps) {
  const {style: chromeStyle} = useChromeThemeProps(diffsChromeMapping)
  const themeChromeStyle = Object.keys(chromeStyle).length > 0 ? chromeStyle : undefined
  const handleValueChange = useCallback(
    ({value}: Tabs.ValueChangeDetails) => {
      if (isDiffView(value)) {
        onViewOpened(value)
      }
    },
    [onViewOpened],
  )
  return (
    // The first open of the Semantic Diff tab starts the symbol reads, so a tab opens only on a
    // click, Enter or Space, and not when the arrow keys move the focus to it. A panel mounts at
    // its first open and then stays mounted.
    <Tabs.Root
      activationMode="manual"
      className={css({display: 'contents'})}
      lazyMount
      value={activeView}
      onValueChange={handleValueChange}
    >
      <Tabs.List
        aria-label="Diff views"
        className={cx(
          TAB_LIST_CLASS,
          isNullish(themeChromeStyle) && css({bg: 'var(--diffs-sidebar-bg)'}),
        )}
        style={themeChromeStyle}
      >
        {DIFF_VIEW_TABS.map(({label, view}) => (
          <Tabs.Trigger key={view} className={TAB_CLASS} value={view}>
            {label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {children}
    </Tabs.Root>
  )
}

interface DiffViewPanelProps {
  children: ReactNode
  view: DiffView
}

export function DiffViewPanel({children, view}: DiffViewPanelProps) {
  const tabs = useTabsContext()
  return (
    <Tabs.Content className={PANEL_CLASS} hidden={false} inert={tabs.value !== view} value={view}>
      {children}
    </Tabs.Content>
  )
}

function isDiffView(value: string): value is DiffView {
  return value === 'full' || value === 'semantic'
}
