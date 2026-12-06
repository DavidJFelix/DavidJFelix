import {IconBrandGithub} from '@pierre/icons'
import {Link} from '@tanstack/react-router'
import {useSelector, useStore} from '@xstate/store-react'
import {type ReactNode, useCallback, useMemo, useRef, useSyncExternalStore} from 'react'

import {css, cx} from 'styled-system/css'

import {SiteMark} from '@/components/site-mark'
import {
  type GitHubSession,
  getCurrentReturnPath,
  getGitHubLoginURL,
  useGitHubSession,
} from '@/diffs/components/hooks/use-github-session'
import {Button} from '@/diffs/components/ui/button'
import {type InboxItemsState, useInboxItems} from '@/inbox/components/hooks/use-inbox-items'
import {
  countActiveInboxFilters,
  filterInboxItems,
  listInboxFilterOptions,
} from '@/inbox/lib/inbox-filters'
import {type InboxFiltersStore, inboxFiltersLogic} from '@/inbox/state/inbox-filters-store'

import {InboxFilterBar} from './inbox-filter-bar'
import {InboxList, InboxSkeleton, listSurfaceClass} from './inbox-list'

const pageClass = css({display: 'flex', minH: 'svh', flexDirection: 'column', alignItems: 'center'})

const mainClass = css({w: '4xl', maxW: 'screen', px: '6', py: '8'})

const headerClass = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  columnGap: '6',
  rowGap: '2',
  mb: '6',
})

const headingClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1.5',
  fontSize: '2xl',
  lineHeight: '[2rem]',
  fontWeight: 'semibold',
  letterSpacing: 'tight',
})

const headerLinksClass = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  columnGap: '4',
  rowGap: '1',
  color: 'diffs.muted.foreground',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
})

const summaryClass = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  columnGap: '3',
  mb: '3',
  minH: '[1.25rem]',
  color: 'diffs.muted.foreground',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
  textWrap: '[pretty]',
})

const panelClass = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: '1',
  px: '4',
  py: '5',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
})

const panelTitleClass = css({fontWeight: 'medium', textWrap: '[pretty]'})

const panelTextClass = css({
  maxW: '[65ch]',
  color: 'diffs.muted.foreground',
  textWrap: '[pretty]',
})

const panelActionClass = css({mt: '3'})

const clearFiltersClass = css({
  cursor: 'pointer',
  rounded: 'diffs.sm',
  // Same keyboard focus outline as the rows.
  _focusVisible: {
    outline: '[2px solid]',
    outlineColor: 'currentColor !important',
    outlineOffset: '[2px]',
  },
})

// The page updates the times of the rows at this interval, also when the list does not load again.
const CLOCK_TICK_MS = 30_000

export function InboxPage() {
  const session = useGitHubSession()
  const inbox = useInboxItems(session.status === 'authenticated')
  const clockTime = useSyncExternalStore(subscribeToClock, readClock, readClock)
  const now = useMemo(() => new Date(clockTime), [clockTime])
  return <InboxView session={session} inbox={inbox} now={now} />
}

function subscribeToClock(onTick: () => void): () => void {
  const timer = window.setInterval(onTick, CLOCK_TICK_MS)
  return () => {
    window.clearInterval(timer)
  }
}

// Whole seconds, so that the reads in one render give the same value, except at the start of a new
// second.
function readClock(): number {
  return Math.floor(Date.now() / 1000) * 1000
}

interface InboxViewProps {
  session: GitHubSession
  inbox: InboxItemsState
  now: Date
}

export function InboxView({session, inbox, now}: InboxViewProps) {
  // The filters live as long as the page, so a reload of the list keeps them.
  const filtersStore = useStore(inboxFiltersLogic)
  return (
    <div className={pageClass}>
      <main className={mainClass}>
        <header className={headerClass}>
          <h1 className={headingClass}>
            <SiteMark />
            Inbox
          </h1>
          <div className={headerLinksClass}>
            <Link to="/diffs" className="inline-link">
              Open a diff URL
            </Link>
            {session.status === 'authenticated' ? (
              <span>
                <span className={css({srOnly: true})}>Signed in as </span>
                {session.login}
              </span>
            ) : null}
          </div>
        </header>
        <InboxContent session={session} inbox={inbox} now={now} filtersStore={filtersStore} />
      </main>
    </div>
  )
}

interface InboxContentProps extends InboxViewProps {
  filtersStore: InboxFiltersStore
}

function InboxContent({session, inbox, now, filtersStore}: InboxContentProps) {
  if (session.status === 'anonymous') {
    return <SignedOutPanel />
  }
  if (session.status === 'loading' || inbox.status === 'idle' || inbox.status === 'loading') {
    return (
      <>
        <output className={summaryClass}>
          <span className={css({srOnly: true})}>Loading your open pull requests</span>
        </output>
        <InboxSkeleton />
      </>
    )
  }
  if (inbox.status === 'sign-in-again') {
    return (
      <Panel title="GitHub rejected your sign-in. Sign in again.">
        <Button type="button" size="sm" className={panelActionClass} onClick={navigateToLogin}>
          <IconBrandGithub className={css({w: '3.5', h: '3.5', mr: '1.5'})} />
          Sign in again
        </Button>
      </Panel>
    )
  }
  if (inbox.status === 'error') {
    return (
      <Panel title="GitHub could not list your pull requests just now.">
        <p className={panelTextClass}>Come back to this tab after a minute to try again.</p>
      </Panel>
    )
  }
  if (inbox.items.length === 0) {
    return (
      <Panel title="No open pull requests">
        <p className={panelTextClass}>
          Right now no pull request waits for your review, is assigned to you, or is open in your
          repositories, your organizations or the repositories you watch.
        </p>
        <Button asChild variant="outline" size="sm" className={panelActionClass}>
          <Link to="/diffs">Open a diff URL</Link>
        </Button>
      </Panel>
    )
  }
  return <FilteredInbox inbox={inbox} now={now} filtersStore={filtersStore} />
}

interface FilteredInboxProps {
  inbox: InboxItemsState
  now: Date
  filtersStore: InboxFiltersStore
}

function FilteredInbox({inbox, now, filtersStore}: FilteredInboxProps) {
  const filters = useSelector(filtersStore, ({context}) => context)
  const options = useMemo(() => listInboxFilterOptions(inbox.items), [inbox.items])
  const shownItems = useMemo(
    () => filterInboxItems({items: inbox.items, filters}),
    [inbox.items, filters],
  )
  const isFiltered = countActiveInboxFilters(filters) > 0
  const searchInputRef = useRef<HTMLInputElement>(null)
  const clearFilters = useCallback(() => {
    filtersStore.trigger.cleared()
    searchInputRef.current?.focus()
  }, [filtersStore])
  return (
    <>
      <InboxFilterBar
        filters={filters}
        options={options}
        store={filtersStore}
        searchInputRef={searchInputRef}
      />
      <div className={summaryClass}>
        <output>{readSummary({inbox, shownCount: shownItems.length, isFiltered})}</output>
        {isFiltered ? (
          <button
            type="button"
            className={cx('inline-link', clearFiltersClass)}
            onClick={clearFilters}
          >
            Clear filters
          </button>
        ) : null}
      </div>
      {shownItems.length > 0 ? (
        <InboxList items={shownItems} now={now} />
      ) : (
        <Panel title="No pull requests match these filters.">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={panelActionClass}
            onClick={clearFilters}
          >
            Clear filters
          </Button>
        </Panel>
      )}
    </>
  )
}

interface ReadSummaryParams {
  inbox: InboxItemsState
  shownCount: number
  isFiltered: boolean
}

function readSummary({
  inbox: {items, isTruncated},
  shownCount,
  isFiltered,
}: ReadSummaryParams): string {
  const noun = items.length === 1 ? 'pull request' : 'pull requests'
  const count = isFiltered
    ? `${shownCount} of ${items.length} ${noun}`
    : `${items.length} open ${noun}`
  return isTruncated
    ? `${count}. GitHub has more, so the list shows the most recently updated.`
    : count
}

function SignedOutPanel() {
  return (
    <Panel title="Sign in to see your inbox">
      <p className={panelTextClass}>
        The inbox lists the open pull requests that wait for your review, that are assigned to you,
        or that are in your repositories, your organizations and the repositories you watch.
      </p>
      <Button type="button" size="sm" className={panelActionClass} onClick={navigateToLogin}>
        <IconBrandGithub className={css({w: '3.5', h: '3.5', mr: '1.5'})} />
        Sign in with GitHub
      </Button>
    </Panel>
  )
}

interface PanelProps {
  title: string
  children: ReactNode
}

function Panel({title, children}: PanelProps) {
  return (
    <section className={cx(listSurfaceClass, panelClass)}>
      <p className={panelTitleClass}>{title}</p>
      {children}
    </section>
  )
}

function navigateToLogin(): void {
  window.location.assign(getGitHubLoginURL(getCurrentReturnPath()))
}
