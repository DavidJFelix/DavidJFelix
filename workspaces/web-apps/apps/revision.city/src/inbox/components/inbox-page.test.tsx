import '@testing-library/jest-dom/vitest'
import {
  type AnyRouter,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {type Atom, createAtom, useAtom} from '@xstate/store-react'
import type {ComponentProps} from 'react'
import {expect, test, vi} from 'vitest'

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
    requestedReviewerLogins: [],
    requestedTeamCombinedSlugs: [],
    reasons: ['assigned'],
    ...fields,
  }
}

function loaded(items: InboxItem[], isTruncated = false): InboxItemsState {
  return {status: 'loaded', items, isTruncated}
}

// The pick lists place their menus with Floating UI, which needs a ResizeObserver that jsdom does
// not have.
class StubResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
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
  vi.stubGlobal('ResizeObserver', StubResizeObserver)
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({initialEntries: ['/inbox']}),
  })
  render(<RouterProvider router={router} />)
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
  item({
    number: 1,
    title: 'Add the inbox page',
    authorLogin: 'alice',
    assigneeLogins: ['carol', 'dave'],
    requestedReviewerLogins: ['erin'],
    reasons: ['review-requested', 'assigned'],
  }),
  item({
    number: 2,
    repo: 'api',
    title: 'Retry webhooks',
    authorLogin: 'bob',
    draft: true,
    requestedTeamCombinedSlugs: ['acme/core'],
    reasons: ['owned'],
  }),
  item({
    number: 3,
    owner: 'labs',
    repo: 'docs',
    title: 'Fix a typo',
    draft: true,
    reasons: ['watched'],
  }),
]

async function renderFilterInbox(items: InboxItem[] = FILTER_ITEMS): Promise<RenderedInbox> {
  return renderInbox({session: SIGNED_IN, inbox: loaded(items), now: NOW})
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
  const toggle = screen.getByRole('checkbox', {name: 'Hide drafts'})
  fireEvent.click(toggle)
  await waitFor(() => {
    expect(toggle).toBeChecked()
  })
}

async function togglePick(control: string, value: string): Promise<void> {
  const trigger = screen.getByRole('button', {name: new RegExp(`^${control}`, 'u')})
  if (trigger.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(trigger)
  }
  const name = new RegExp(`^${value}`, 'u')
  const option = await screen.findByRole('menuitemcheckbox', {name})
  const wasPicked = option.getAttribute('aria-checked') === 'true'
  fireEvent.click(option)
  // A value that leaves the list can come back as a new item, so query again.
  await waitFor(() => {
    expect(
      screen.queryByRole('menuitemcheckbox', {name, checked: wasPicked}),
    ).not.toBeInTheDocument()
  })
}

async function closeMenu(): Promise<void> {
  fireEvent.keyDown(screen.getByRole('menu'), {key: 'Escape'})
  await waitFor(() => {
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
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

test.each([
  {control: 'Repository', value: 'acme/api', expected: [2]},
  {control: 'Author', value: 'alice', expected: [1]},
  {control: 'Assignee', value: 'carol', expected: [1]},
  {control: 'Reviewer', value: 'erin', expected: [1]},
  {control: 'Reviewer', value: 'acme/core', expected: [2]},
  {control: 'Reason', value: 'Review requested', expected: [1]},
  {control: 'Reason', value: 'Watching', expected: [3]},
])('a pick of $value in $control filters the rows', async ({control, value, expected}) => {
  await renderFilterInbox()

  await togglePick(control, value)

  expect(shownPullRequestNumbers()).toEqual(expected)
  expect(screen.getByRole('button', {name: `${control}, 1 picked`})).toBeInTheDocument()
})

test('a second value in one control adds its rows, and a second control narrows them', async () => {
  await renderFilterInbox()

  await togglePick('Repository', 'acme/web')
  await togglePick('Repository', 'labs/docs')
  expect(shownPullRequestNumbers()).toEqual([1, 3])
  await togglePick('Reason', 'Watching')

  expect(shownPullRequestNumbers()).toEqual([3])
  expect(screen.getByRole('status')).toHaveTextContent('1 of 3 pull requests')
})

test('a pick keeps the other values of its control and their numbers of pull requests', async () => {
  await renderFilterInbox([...FILTER_ITEMS, item({number: 4, repo: 'api'})])

  await togglePick('Repository', 'acme/api')

  const names = screen.getAllByRole('menuitemcheckbox').map((option) => option.textContent)
  expect(names).toEqual(['acme/api2', 'acme/web1', 'labs/docs1'])
})

test('a control with no values is hidden', async () => {
  await renderFilterInbox(
    FILTER_ITEMS.map((filterItem) => ({
      ...filterItem,
      assigneeLogins: [],
      requestedReviewerLogins: [],
      requestedTeamCombinedSlugs: [],
    })),
  )

  expect(screen.queryByRole('button', {name: /^Assignee/u})).not.toBeInTheDocument()
  expect(screen.queryByRole('button', {name: /^Reviewer/u})).not.toBeInTheDocument()
  expect(screen.getByRole('button', {name: 'Repository'})).toBeInTheDocument()
})

test('a picked value that leaves the list stays in its control, so it can be turned off', async () => {
  const {inboxAtom} = await renderFilterInbox()
  await togglePick('Author', 'bob')
  act(() => {
    inboxAtom.set(loaded(FILTER_ITEMS.filter((filterItem) => filterItem.number !== 2)))
  })
  expect(screen.getByRole('menuitemcheckbox', {name: /^bob/u})).toHaveTextContent('bob0')

  await togglePick('Author', 'bob')

  expect(shownPullRequestNumbers()).toEqual([1, 3])
})

test('clear removes the filters and moves the focus to the search box', async () => {
  await renderFilterInbox()
  search('retry')
  await hideDrafts()
  await togglePick('Author', 'alice')
  await closeMenu()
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
  expect(screen.getByRole('button', {name: 'Author'})).toBeInTheDocument()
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
  await togglePick('Repository', 'acme/web')

  expect(router.state.location.href).toBe('/inbox')
  expect(shownPullRequestNumbers()).toEqual([1])
})
