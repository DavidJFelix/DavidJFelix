import '@testing-library/jest-dom/vitest'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {render, screen, waitFor, within} from '@testing-library/react'
import type {ReactNode} from 'react'
import {expect, test, vi} from 'vitest'

import type {InboxItem, InboxReview, InboxReviewStatus} from '@/inbox/lib/inbox-item'

import {InboxList, InboxSkeleton} from './inbox-list'

const NOW = new Date('2026-11-18T12:00:00Z')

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

function review(fields: Partial<InboxReview> = {}): InboxReview {
  return {
    status: 'passed',
    reportedFindingCount: 0,
    startedAt: new Date('2026-11-18T08:55:00Z'),
    ...fields,
  }
}

// Renders the content on /inbox in a router that has the path the rows link to.
function renderInRouter(content: ReactNode): void {
  const rootRoute = createRootRoute()
  const routeTree = rootRoute.addChildren([
    createRoute({getParentRoute: () => rootRoute, path: '/inbox', component: () => content}),
    createRoute({getParentRoute: () => rootRoute, path: '/diffs/$'}),
  ])
  // The router restores the scroll position after a navigation, and jsdom has no scrolling.
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({initialEntries: ['/inbox']}),
  })
  render(<RouterProvider router={router} />)
}

async function renderList(items: InboxItem[]): Promise<void> {
  renderInRouter(<InboxList items={items} now={NOW} />)
  await screen.findByRole('list')
}

test('each item is one row in the list', async () => {
  await renderList([item(), item({number: 43, title: 'Fix the inbox page'})])

  expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(2)
})

test('a row is one link to the pull request in the viewer', async () => {
  await renderList([item()])

  const row = screen.getByRole('link', {name: /Add the inbox page/})
  expect(row).toHaveAttribute('href', '/diffs/acme/web/pull/42')
  expect(row).toHaveTextContent('acme/web#42')
})

test('a draft has the draft badge and a ready pull request has none', async () => {
  await renderList([item({title: 'Ready'}), item({number: 43, title: 'Not ready', draft: true})])

  expect(within(screen.getByRole('link', {name: /Not ready/})).getByText('Draft')).toBeVisible()
  expect(
    within(screen.getByRole('link', {name: /^Ready/})).queryByText('Draft'),
  ).not.toBeInTheDocument()
})

test('a row names the author and each reason', async () => {
  await renderList([item({authorLogin: 'contributor', reasons: ['review-requested', 'member']})])

  const row = within(screen.getByRole('link', {name: /Add the inbox page/}))
  for (const words of ['by contributor', 'Review requested', 'Your organization']) {
    expect(row.getByText(words)).toBeInTheDocument()
  }
})

test('the time of the last update is a time element with the ISO time', async () => {
  const updatedAt = '2026-11-18T09:00:00.000Z'
  await renderList([item({updatedAt: new Date(updatedAt)})])

  const time = screen.getByText('3 hours ago')
  expect(time.tagName).toBe('TIME')
  expect(time).toHaveAttribute('dateTime', updatedAt)
  expect(time).toHaveAttribute('title', expect.stringContaining('2026'))
})

test('a row with no update time has no time element', async () => {
  await renderList([item()])

  expect(screen.queryByRole('time')).not.toBeInTheDocument()
})

test.each<{status: InboxReviewStatus; reportedFindingCount: number; words: string}>([
  {status: 'in-progress', reportedFindingCount: 0, words: 'Review running'},
  {status: 'passed', reportedFindingCount: 0, words: 'Review passed'},
  {status: 'failed', reportedFindingCount: 3, words: '3 findings'},
  {status: 'failed-resolvable', reportedFindingCount: 2, words: '2 findings'},
  {status: 'resolved', reportedFindingCount: 2, words: 'Findings resolved'},
  {status: 'dismissed', reportedFindingCount: 4, words: 'Findings dismissed'},
])('a $status review says "$words"', async ({status, reportedFindingCount, words}) => {
  await renderList([item({latestReview: review({status, reportedFindingCount})})])

  expect(within(screen.getByRole('link')).getByText(words)).toBeVisible()
})

test.each([
  {reportedFindingCount: 1, words: '1 finding'},
  {reportedFindingCount: 12, words: '12 findings'},
])(
  'a review with $reportedFindingCount findings says "$words"',
  async ({reportedFindingCount, words}) => {
    await renderList([item({latestReview: review({status: 'failed', reportedFindingCount})})])

    expect(screen.getByText(words)).toBeVisible()
  },
)

test('a failed review with no findings says that the review did not finish', async () => {
  await renderList([item({latestReview: review({status: 'failed', reportedFindingCount: 0})})])

  expect(screen.getByText('Review did not finish')).toBeVisible()
  expect(screen.queryByText(/finding/)).not.toBeInTheDocument()
})

test('a row with no review shows no review status', async () => {
  await renderList([item()])

  const row = screen.getByRole('link')
  expect(within(row).queryByText(/review|finding/i)).not.toBeInTheDocument()
})

test('a screen reader hears the review after the title and before the details', async () => {
  await renderList([
    item({
      authorLogin: 'contributor',
      latestReview: review({status: 'failed-resolvable', reportedFindingCount: 3}),
    }),
  ])

  expect(screen.getByRole('link')).toHaveAccessibleName(
    /^Add the inbox page\s*3 findings\s*acme\/web#42\s*by contributor/,
  )
})

test.each([
  {
    name: 'a finished review',
    latestReview: review({finishedAt: new Date('2026-11-18T09:00:00Z')}),
    tooltip: 'Finished 3 hours ago',
  },
  {
    name: 'a running review',
    latestReview: review({status: 'in-progress', startedAt: new Date('2026-11-18T11:55:00Z')}),
    tooltip: 'Started 5 minutes ago',
  },
  {
    name: 'a review with findings',
    latestReview: review({
      status: 'failed',
      reportedFindingCount: 2,
      highestReportedSeverity: 'critical',
      finishedAt: new Date('2026-11-18T10:00:00Z'),
    }),
    tooltip: 'Finished 2 hours ago\nHighest severity: critical',
  },
])(
  'the status of $name has the time of the review as its tooltip',
  async ({latestReview, tooltip}) => {
    await renderList([item({latestReview})])

    expect(screen.getByTitle(/^(Started|Finished) /)).toHaveAttribute('title', tooltip)
  },
)

test('the status of a review with a start time that is not a time has no tooltip', async () => {
  await renderList([item({latestReview: review({startedAt: new Date(Number.NaN)})})])

  expect(screen.getByText('Review passed')).not.toHaveAttribute('title')
})

test('the skeleton rows are hidden from screen readers', async () => {
  renderInRouter(<InboxSkeleton />)

  await waitFor(() => {
    expect(screen.getAllByRole('listitem', {hidden: true})).toHaveLength(6)
  })
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
})
