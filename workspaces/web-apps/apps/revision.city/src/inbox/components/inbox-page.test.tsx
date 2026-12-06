import '@testing-library/jest-dom/vitest'
import {
  type AnyRouter,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {act, cleanup, fireEvent, render, screen, within} from '@testing-library/react'
import {type Atom, createAtom, useAtom} from '@xstate/store-react'
import type {ComponentProps} from 'react'
import {expect, onTestFinished, test, vi} from 'vitest'

import type {GitHubSession} from '@/diffs/components/hooks/use-github-session'
import type {InboxItemsState} from '@/inbox/components/hooks/use-inbox-items'
import type {InboxItem} from '@/inbox/lib/inbox-item'

import {InboxView} from './inbox-page'

const NOW = new Date('2026-11-18T12:00:00Z')
const SIGNED_IN: GitHubSession = {status: 'authenticated', login: 'maintainer'}

function item(fields: Partial<InboxItem> = {}): InboxItem {
  return {
    owner: 'acme',
    repo: 'web',
    number: 42,
    title: 'Add the inbox page',
    draft: false,
    assigneeLogins: [],
    reasons: ['assigned'],
    ...fields,
  }
}

function loaded(items: InboxItem[], isTruncated = false): InboxItemsState {
  return {status: 'loaded', items, isTruncated}
}

interface RenderedInbox {
  router: AnyRouter
  // Set it to give the view a new list, as a reload of the list does.
  inboxAtom: Atom<InboxItemsState>
}

// Renders the view on /inbox in a router that has the paths its links point to.
async function renderInbox(props: ComponentProps<typeof InboxView>): Promise<RenderedInbox> {
  const inboxAtom = createAtom(props.inbox)
  function InboxRoute() {
    return <InboxView {...props} inbox={useAtom(inboxAtom)} />
  }
  const rootRoute = createRootRoute()
  const routeTree = rootRoute.addChildren([
    createRoute({getParentRoute: () => rootRoute, path: '/inbox', component: InboxRoute}),
    createRoute({getParentRoute: () => rootRoute, path: '/diffs'}),
    createRoute({getParentRoute: () => rootRoute, path: '/diffs/$'}),
  ])
  // The router restores the scroll position after a navigation, and jsdom has no scrolling.
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({initialEntries: ['/inbox']}),
  })
  render(<RouterProvider router={router} />)
  onTestFinished(cleanup)
  await screen.findByRole('heading', {level: 1, name: 'Inbox'})
  return {router, inboxAtom}
}

test.each([
  {
    name: 'the session is loading',
    session: {status: 'loading'},
    inbox: {status: 'idle', items: [], isTruncated: false},
    words: 'Loading your open pull requests',
  },
  {
    name: 'the list is loading',
    session: SIGNED_IN,
    inbox: {status: 'loading', items: [], isTruncated: false},
    words: 'Loading your open pull requests',
  },
  {
    name: 'the visitor is signed out',
    session: {status: 'anonymous'},
    inbox: {status: 'idle', items: [], isTruncated: false},
    words: 'Sign in to see your inbox',
  },
  {
    name: 'GitHub rejected the sign-in',
    session: SIGNED_IN,
    inbox: {status: 'sign-in-again', items: [], isTruncated: false},
    words: 'GitHub rejected your sign-in. Sign in again.',
  },
  {
    name: 'GitHub could not list the pull requests',
    session: SIGNED_IN,
    inbox: {status: 'error', items: [], isTruncated: false},
    words: 'GitHub could not list your pull requests just now.',
  },
  {
    name: 'the list is empty',
    session: SIGNED_IN,
    inbox: loaded([]),
    words: 'No open pull requests',
  },
  {
    name: 'the list has one pull request',
    session: SIGNED_IN,
    inbox: loaded([item()]),
    words: '1 open pull request',
  },
  {
    name: 'the list is truncated',
    session: SIGNED_IN,
    inbox: loaded([item(), item({number: 43})], true),
    words: '2 open pull requests. GitHub has more, so the list shows the most recently updated.',
  },
] satisfies Array<{name: string; session: GitHubSession; inbox: InboxItemsState; words: string}>)(
  'when $name, the page says "$words"',
  async ({session, inbox, words}) => {
    await renderInbox({session, inbox, now: NOW})

    expect(screen.getByText(words)).toBeInTheDocument()
  },
)

test.each([
  {
    name: 'signed-out',
    session: {status: 'anonymous'},
    inbox: {status: 'idle', items: [], isTruncated: false},
    button: 'Sign in with GitHub',
  },
  {
    name: 'rejected',
    session: SIGNED_IN,
    inbox: {status: 'sign-in-again', items: [], isTruncated: false},
    button: 'Sign in again',
  },
] satisfies Array<{name: string; session: GitHubSession; inbox: InboxItemsState; button: string}>)(
  'a $name visitor gets the "$button" button',
  async ({session, inbox, button}) => {
    await renderInbox({session, inbox, now: NOW})

    expect(screen.getByRole('button', {name: button})).toBeInTheDocument()
  },
)

test('the skeleton rows are hidden from screen readers', async () => {
  await renderInbox({session: {status: 'loading'}, inbox: loaded([]), now: NOW})

  expect(screen.getByRole('status')).toHaveTextContent('Loading your open pull requests')
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
})

test('the empty inbox links to the page that opens any diff URL', async () => {
  await renderInbox({session: SIGNED_IN, inbox: loaded([]), now: NOW})

  const links = screen.getAllByRole('link', {name: 'Open a diff URL'})
  expect(links.map((link) => link.getAttribute('href'))).toEqual(['/diffs', '/diffs'])
})

test('the header shows the login of the signed-in visitor', async () => {
  await renderInbox({session: SIGNED_IN, inbox: loaded([]), now: NOW})

  expect(screen.getByText('maintainer')).toHaveTextContent('Signed in as maintainer')
})

const FILTER_ITEMS = [
  item({number: 1, title: 'Add the inbox page', authorLogin: 'alice'}),
  item({number: 2, repo: 'api', title: 'Retry webhooks', authorLogin: 'bob', draft: true}),
  item({number: 3, owner: 'labs', repo: 'docs', title: 'Fix a typo', draft: true}),
]

async function renderFilterInbox(): Promise<RenderedInbox> {
  return renderInbox({session: SIGNED_IN, inbox: loaded(FILTER_ITEMS), now: NOW})
}

function shownPullRequestNumbers(): number[] {
  const list = screen.queryByRole('list')
  if (list === null) {
    return []
  }
  return within(list)
    .getAllByRole('link')
    .map((link) => Number(link.getAttribute('href')?.split('/').at(-1)))
}

function search(query: string): void {
  fireEvent.change(screen.getByRole('searchbox', {name: 'Search pull requests'}), {
    target: {value: query},
  })
}

async function hideDrafts(): Promise<void> {
  await act(async () => {
    screen.getByText('Hide drafts').click()
  })
}

test('typing in the search box filters the rows', async () => {
  await renderFilterInbox()

  search('typo')

  expect(shownPullRequestNumbers()).toEqual([3])
  expect(screen.getByRole('status')).toHaveTextContent('1 of 3 pull requests')
})

test('the drafts switch hides the drafts', async () => {
  await renderFilterInbox()

  await hideDrafts()

  expect(shownPullRequestNumbers()).toEqual([1])
  expect(screen.getByRole('checkbox', {name: 'Hide drafts'})).toBeChecked()
})

test('the search box and the drafts switch filter together', async () => {
  await renderFilterInbox()

  search('acme')
  expect(shownPullRequestNumbers()).toEqual([1, 2])
  await hideDrafts()

  expect(shownPullRequestNumbers()).toEqual([1])
  expect(screen.getByRole('status')).toHaveTextContent('1 of 3 pull requests')
})

test('clear removes the filters and moves the focus to the search box', async () => {
  await renderFilterInbox()
  search('retry')
  await hideDrafts()
  expect(screen.getByRole('status')).toHaveTextContent('0 of 3 pull requests')

  await act(async () => {
    screen.getAllByRole('button', {name: 'Clear filters'})[0]?.click()
  })

  expect(shownPullRequestNumbers()).toEqual([1, 2, 3])
  expect(screen.getByRole('status')).toHaveTextContent('3 open pull requests')
  expect(screen.queryByRole('button', {name: 'Clear filters'})).not.toBeInTheDocument()
  expect(screen.getByRole('searchbox')).toHaveFocus()
  expect(screen.getByRole('searchbox')).toHaveValue('')
  expect(screen.getByRole('checkbox', {name: 'Hide drafts'})).not.toBeChecked()
})

test('when nothing matches, the page says so and offers a clear', async () => {
  await renderFilterInbox()

  search('kubernetes')

  expect(screen.getByText('No pull requests match these filters.')).toBeInTheDocument()
  await act(async () => {
    screen.getAllByRole('button', {name: 'Clear filters'}).at(-1)?.click()
  })
  expect(shownPullRequestNumbers()).toEqual([1, 2, 3])
})

test('the filters stay when the list loads again', async () => {
  const {inboxAtom} = await renderFilterInbox()
  search('retry')

  act(() => {
    inboxAtom.set(loaded([...FILTER_ITEMS, item({number: 5, title: 'Retry the deploy'})]))
  })

  expect(shownPullRequestNumbers()).toEqual([2, 5])
  expect(screen.getByRole('searchbox')).toHaveValue('retry')
})

test('a filter does not change the address', async () => {
  const {router} = await renderFilterInbox()

  search('inbox')
  await hideDrafts()

  expect(router.state.location.href).toBe('/inbox')
  expect(shownPullRequestNumbers()).toEqual([1])
})
