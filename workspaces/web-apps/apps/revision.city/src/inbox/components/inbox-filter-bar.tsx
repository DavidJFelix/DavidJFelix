import {IconChevronSm, IconSearch} from '@pierre/icons'
import {type ChangeEvent, type RefObject, useCallback} from 'react'

import {css} from 'styled-system/css'

import {Button} from '@/diffs/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/diffs/components/ui/dropdown-menu'
import {Switch} from '@/diffs/components/ui/switch'
import type {InboxFilterOption, InboxFilterOptions, InboxFilters} from '@/inbox/lib/inbox-filters'
import type {InboxReason} from '@/inbox/lib/inbox-item'
import type {InboxFiltersStore} from '@/inbox/state/inbox-filters-store'

import {REASON_LABELS} from './inbox-list'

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

const pickedCountClass = css({
  minW: '4',
  rounded: 'full',
  bg: 'diffs.primary',
  color: 'diffs.primary.foreground',
  px: '1',
  fontSize: 'xs',
  lineHeight: '[1rem]',
  fontVariantNumeric: 'tabular-nums',
  textAlign: 'center',
})

const chevronClass = css({color: 'diffs.muted.foreground'})

const menuClass = css({minW: '48', maxW: '80', maxH: '80', overflowY: 'auto'})

const optionValueClass = css({flex: '1', minW: '0', truncate: true})

const optionCountClass = css({
  ms: '4',
  color: 'diffs.muted.foreground',
  fontVariantNumeric: 'tabular-nums',
})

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
  // The values of the whole inbox, so that a pick does not hide the other values of its control.
  options: InboxFilterOptions
  store: InboxFiltersStore
  searchInputRef: RefObject<HTMLInputElement | null>
}

export function InboxFilterBar({filters, options, store, searchInputRef}: InboxFilterBarProps) {
  const changeQuery = useCallback(
    ({currentTarget}: ChangeEvent<HTMLInputElement>) => {
      store.trigger.queryChanged({query: currentTarget.value})
    },
    [store],
  )
  const toggleRepository = useCallback(
    (repositoryFullName: string) => {
      store.trigger.repositoryToggled({repositoryFullName})
    },
    [store],
  )
  const toggleAuthor = useCallback(
    (authorLogin: string) => {
      store.trigger.authorToggled({authorLogin})
    },
    [store],
  )
  const toggleAssignee = useCallback(
    (assigneeLogin: string) => {
      store.trigger.assigneeToggled({assigneeLogin})
    },
    [store],
  )
  const toggleRequestedReviewer = useCallback(
    (requestedReviewer: string) => {
      store.trigger.requestedReviewerToggled({requestedReviewer})
    },
    [store],
  )
  const toggleReason = useCallback(
    (reason: InboxReason) => {
      store.trigger.reasonToggled({reason})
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
        <PickList
          label="Repository"
          options={options.repositoryFullNames}
          picked={filters.repositoryFullNames}
          onToggle={toggleRepository}
        />
        <PickList
          label="Author"
          options={options.authorLogins}
          picked={filters.authorLogins}
          onToggle={toggleAuthor}
        />
        <PickList
          label="Assignee"
          options={options.assigneeLogins}
          picked={filters.assigneeLogins}
          onToggle={toggleAssignee}
        />
        <PickList
          label="Reviewer"
          options={options.requestedReviewers}
          picked={filters.requestedReviewers}
          onToggle={toggleRequestedReviewer}
        />
        <PickList
          label="Reason"
          options={options.reasons}
          picked={filters.reasons}
          formatValue={formatReason}
          onToggle={toggleReason}
        />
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

function formatReason(reason: InboxReason): string {
  return REASON_LABELS[reason]
}

interface PickListProps<Value extends string> {
  label: string
  options: readonly InboxFilterOption<Value>[]
  picked: readonly Value[]
  formatValue?: (value: Value) => string
  onToggle: (value: Value) => void
}

function PickList<Value extends string>({
  label,
  options,
  picked,
  formatValue = String,
  onToggle,
}: PickListProps<Value>) {
  const pickedKeys = new Set(picked.map((value) => value.toLowerCase()))
  const optionKeys = new Set(options.map((option) => option.value.toLowerCase()))
  // A reload of the list can drop the last pull request of a picked value. The value stays in the
  // list with no pull requests, so that the visitor can turn it off.
  const shownOptions = [
    ...options,
    ...picked
      .filter((value) => !optionKeys.has(value.toLowerCase()))
      .map((value) => ({value, count: 0})),
  ]
  if (shownOptions.length === 0) {
    return null
  }
  return (
    <DropdownMenu align="start">
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={picked.length > 0 ? `${label}, ${picked.length} picked` : undefined}
        >
          {label}
          {picked.length > 0 ? <span className={pickedCountClass}>{picked.length}</span> : null}
          <IconChevronSm aria-hidden className={chevronClass} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className={menuClass}>
        {shownOptions.map((option) => (
          <PickListOption
            key={option.value}
            option={option}
            isPicked={pickedKeys.has(option.value.toLowerCase())}
            formatValue={formatValue}
            onToggle={onToggle}
          />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

interface PickListOptionProps<Value extends string> {
  option: InboxFilterOption<Value>
  isPicked: boolean
  formatValue: (value: Value) => string
  onToggle: (value: Value) => void
}

function PickListOption<Value extends string>({
  option: {value, count},
  isPicked,
  formatValue,
  onToggle,
}: PickListOptionProps<Value>) {
  const toggle = useCallback(() => {
    onToggle(value)
  }, [onToggle, value])
  return (
    <DropdownMenuCheckboxItem
      value={value}
      checked={isPicked}
      closeOnSelect={false}
      onCheckedChange={toggle}
    >
      <span className={optionValueClass}>{formatValue(value)}</span>
      <span className={optionCountClass}>{count}</span>
    </DropdownMenuCheckboxItem>
  )
}
