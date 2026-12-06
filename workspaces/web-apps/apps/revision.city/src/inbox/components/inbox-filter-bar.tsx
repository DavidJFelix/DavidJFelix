import {IconSearch} from '@pierre/icons'
import {type ChangeEvent, type RefObject, useCallback} from 'react'

import {css} from 'styled-system/css'

import {Switch} from '@/diffs/components/ui/switch'
import type {InboxFilters} from '@/inbox/lib/inbox-filters'
import type {InboxFiltersStore} from '@/inbox/state/inbox-filters-store'

const barClass = css({display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2', mb: '4'})

const searchBoxClass = css({
  flex: '[1 1 16rem]',
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  h: '8',
  px: '2.5',
  rounded: 'diffs.md',
  borderWidth: '1px',
  bg: 'diffs.background',
  boxShadow: 'xs',
  color: 'diffs.muted.foreground',
  cursor: 'text',
  transition: '[border-color 150ms ease, box-shadow 150ms ease]',
  _dark: {borderColor: 'neutral.800'},
  // Same focus ring as the buttons.
  _focusWithin: {
    borderColor: 'diffs.ring',
    boxShadow: '[0 0 0 3px color-mix(in oklab, var(--ring) 50%, transparent)]',
  },
})

const searchIconClass = css({w: '3.5', h: '3.5', flexShrink: '0'})

const searchInputClass = css({
  flex: '1',
  minW: '0',
  h: 'full',
  bg: 'transparent',
  color: 'diffs.foreground',
  fontSize: {base: 'md', md: 'sm'},
  lineHeight: '[1.25rem]',
  outline: 'none',
  _placeholder: {color: 'diffs.muted.foreground'},
})

const controlsClass = css({display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2'})

const switchClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  h: '8',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
  cursor: 'pointer',
})

interface InboxFilterBarProps {
  filters: InboxFilters
  store: InboxFiltersStore
  searchInputRef: RefObject<HTMLInputElement | null>
}

export function InboxFilterBar({filters, store, searchInputRef}: InboxFilterBarProps) {
  const changeQuery = useCallback(
    ({currentTarget}: ChangeEvent<HTMLInputElement>) => {
      store.trigger.queryChanged({query: currentTarget.value})
    },
    [store],
  )
  const changeDraftsHidden = useCallback(
    (areDraftsHidden: boolean) => {
      store.trigger.draftsHiddenChanged({areDraftsHidden})
    },
    [store],
  )
  return (
    <search className={barClass}>
      <label className={searchBoxClass}>
        <IconSearch aria-hidden className={searchIconClass} />
        <span className={css({srOnly: true})}>Search pull requests</span>
        <input
          ref={searchInputRef}
          type="search"
          className={searchInputClass}
          placeholder="Title, repository, number or author"
          autoComplete="off"
          spellCheck={false}
          value={filters.query}
          onChange={changeQuery}
        />
      </label>
      <div className={controlsClass}>
        <Switch
          className={switchClass}
          checked={filters.areDraftsHidden}
          onCheckedChange={changeDraftsHidden}
        >
          Hide drafts
        </Switch>
      </div>
    </search>
  )
}
