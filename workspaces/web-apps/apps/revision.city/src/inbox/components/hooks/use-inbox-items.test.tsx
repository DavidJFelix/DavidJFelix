import {act, cleanup, renderHook, waitFor} from '@testing-library/react'
import {HttpResponse, http} from 'msw'
import {setupServer} from 'msw/node'
import {expect, type Mock, onTestFinished, test, vi} from 'vitest'

import {FOCUS_RELOAD_GAP_MS, type InboxItemsState, useInboxItems} from './use-inbox-items'

const ENDPOINT = '/api/inbox'

const server = setupServer()
server.listen({onUnhandledFrame: 'error'})

type Respond = () => Response | Promise<Response>

// Answers each request to the endpoint with the next response in line, so a test gives exactly the
// requests that it expects. A request after the last response is an unhandled request.
function serveInbox(...responses: Respond[]): Mock<Respond> {
  const respond = vi.fn<Respond>()
  for (const response of responses) {
    respond.mockImplementationOnce(response)
  }
  server.use(http.get(ENDPOINT, () => respond()))
  onTestFinished(() => {
    server.resetHandlers()
  })
  return respond
}

function itemJson(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    owner: 'acme',
    repo: 'web',
    number: 1,
    title: 'Change 1',
    draft: false,
    assigneeLogins: [],
    requestedReviewerLogins: [],
    requestedTeamCombinedSlugs: [],
    reasons: ['assigned'],
    ...fields,
  }
}

function inboxBody(items: unknown[], isTruncated = false): Response {
  return HttpResponse.json({items, isTruncated})
}

function titled(...itemTitles: string[]): Response {
  return inboxBody(itemTitles.map((title, index) => itemJson({number: index + 1, title})))
}

async function loadInbox(): Promise<InboxItemsState> {
  const {result} = renderHook(() => useInboxItems(true))
  onTestFinished(cleanup)
  await waitFor(() => {
    expect(['loaded', 'sign-in-again', 'error']).toContain(result.current.status)
  })
  return result.current
}

async function mountLoaded() {
  const hook = renderHook(() => useInboxItems(true))
  onTestFinished(cleanup)
  await waitFor(() => {
    expect(hook.result.current.status).toBe('loaded')
  })
  return hook
}

// Puts the clock under test control, so that a test can move it past the focus reload gap without
// fake timers, which waitFor and msw need.
function controlClock(): {advance: (milliseconds: number) => void} {
  let now = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  return {
    advance: (milliseconds) => {
      now += milliseconds
    },
  }
}

function refocusWindow(): void {
  act(() => {
    window.dispatchEvent(new Event('focus'))
  })
}

// Lets a response that is on its way finish, for a test that expects no change, which waitFor
// alone cannot wait for.
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
  })
}

function titles(state: InboxItemsState): string[] {
  return state.items.map((item) => item.title)
}

test('an item keeps the fields of the endpoint, and its time becomes a date', async () => {
  serveInbox(() =>
    inboxBody([
      itemJson({
        number: 7,
        title: 'Add the inbox',
        authorLogin: 'maintainer',
        updatedAt: '2026-11-18T10:00:00.000Z',
        draft: true,
        assigneeLogins: ['carol', 'dave'],
        requestedReviewerLogins: ['erin'],
        requestedTeamCombinedSlugs: ['acme/core'],
        reasons: ['review-requested', 'assigned', 'member'],
      }),
    ]),
  )

  const {items} = await loadInbox()

  expect(items).toEqual([
    {
      owner: 'acme',
      repo: 'web',
      number: 7,
      title: 'Add the inbox',
      authorLogin: 'maintainer',
      updatedAt: new Date('2026-11-18T10:00:00.000Z'),
      draft: true,
      assigneeLogins: ['carol', 'dave'],
      requestedReviewerLogins: ['erin'],
      requestedTeamCombinedSlugs: ['acme/core'],
      reasons: ['review-requested', 'assigned', 'member'],
    },
  ])
})

test('the items keep the order of the endpoint', async () => {
  serveInbox(() => titled('newest', 'older', 'oldest'))

  const inbox = await loadInbox()

  expect(titles(inbox)).toEqual(['newest', 'older', 'oldest'])
})

test.each([
  {name: 'is not an object', value: 'item'},
  {name: 'has no owner', value: itemJson({owner: undefined})},
  {name: 'has a number that is text', value: itemJson({number: '1'})},
  {name: 'has no title', value: itemJson({title: undefined})},
  {name: 'has no draft flag', value: itemJson({draft: undefined})},
  {name: 'has no assignee list', value: itemJson({assigneeLogins: undefined})},
  {name: 'has an assignee that is not a login', value: itemJson({assigneeLogins: [{}]})},
  {name: 'has no reasons', value: itemJson({reasons: []})},
  {name: 'has only reasons that the client does not know', value: itemJson({reasons: ['other']})},
])('an item that $name is dropped, and the other items stay', async ({value}) => {
  serveInbox(() => inboxBody([value, itemJson({title: 'kept'})]))

  const inbox = await loadInbox()

  expect(inbox.status).toBe('loaded')
  expect(titles(inbox)).toEqual(['kept'])
})

test.each([
  {name: 'missing', value: undefined},
  {name: 'not a list', value: 'erin'},
  {name: 'a list with an entry that is not text', value: ['erin', {}]},
])(
  'a requested reviewer list that is $name reads as empty, and its item stays',
  async ({value}) => {
    serveInbox(() =>
      inboxBody([
        itemJson({
          title: 'kept',
          requestedReviewerLogins: value,
          requestedTeamCombinedSlugs: value,
        }),
      ]),
    )

    const inbox = await loadInbox()

    expect(titles(inbox)).toEqual(['kept'])
    expect(inbox.items[0]?.requestedReviewerLogins).toEqual([])
    expect(inbox.items[0]?.requestedTeamCombinedSlugs).toEqual([])
  },
)

test('an item drops a reason that the client does not know, and gives its reasons in order', async () => {
  serveInbox(() => inboxBody([itemJson({reasons: ['watched', 'other', 'review-requested']})]))

  const {items} = await loadInbox()

  expect(items[0]?.reasons).toEqual(['review-requested', 'watched'])
})

test('an item with an empty author and a time that is not a date has neither', async () => {
  serveInbox(() => inboxBody([itemJson({authorLogin: '', updatedAt: 'yesterday'})]))

  const {items} = await loadInbox()

  expect(items[0]?.authorLogin).toBeUndefined()
  expect(items[0]?.updatedAt).toBeUndefined()
})

function reviewJson(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: 'failed-resolvable',
    reportedFindingCount: 3,
    highestReportedSeverity: 'high',
    startedAt: '2026-11-18T10:00:00.000Z',
    finishedAt: '2026-11-18T10:04:00.000Z',
    ...fields,
  }
}

test('an item keeps its latest review, and the times of the review become dates', async () => {
  serveInbox(() => inboxBody([itemJson({latestReview: reviewJson()})]))

  const {items} = await loadInbox()

  expect(items[0]?.latestReview).toEqual({
    status: 'failed-resolvable',
    reportedFindingCount: 3,
    highestReportedSeverity: 'high',
    startedAt: new Date('2026-11-18T10:00:00.000Z'),
    finishedAt: new Date('2026-11-18T10:04:00.000Z'),
  })
})

test('a running review has no severity and no finish time', async () => {
  const review = {
    status: 'in-progress',
    reportedFindingCount: 0,
    startedAt: '2026-11-18T10:00:00.000Z',
  }
  serveInbox(() => inboxBody([itemJson({latestReview: review})]))

  const {items} = await loadInbox()

  expect(items[0]?.latestReview).toStrictEqual({
    status: 'in-progress',
    reportedFindingCount: 0,
    highestReportedSeverity: undefined,
    startedAt: new Date('2026-11-18T10:00:00.000Z'),
    finishedAt: undefined,
  })
})

test('a review drops an unknown severity and a finish time that is not a date', async () => {
  serveInbox(() =>
    inboxBody([
      itemJson({latestReview: reviewJson({highestReportedSeverity: 'other', finishedAt: 'later'})}),
    ]),
  )

  const {items} = await loadInbox()

  expect(items[0]?.latestReview?.status).toBe('failed-resolvable')
  expect(items[0]?.latestReview?.highestReportedSeverity).toBeUndefined()
  expect(items[0]?.latestReview?.finishedAt).toBeUndefined()
})

test.each([
  {name: 'is not an object', value: 'passed'},
  {name: 'is null', value: null},
  {name: 'has no status', value: reviewJson({status: undefined})},
  {name: 'has a status that the client does not know', value: reviewJson({status: 'superseded'})},
  {name: 'has no start time', value: reviewJson({startedAt: undefined})},
  {name: 'has a start time that is not a date', value: reviewJson({startedAt: 'yesterday'})},
  {name: 'has a start time that is a number', value: reviewJson({startedAt: 1_763_460_000_000})},
  {name: 'has no finding count', value: reviewJson({reportedFindingCount: undefined})},
  {name: 'has a finding count that is text', value: reviewJson({reportedFindingCount: '3'})},
  {name: 'has a finding count below zero', value: reviewJson({reportedFindingCount: -1})},
  {name: 'has a finding count that is not whole', value: reviewJson({reportedFindingCount: 1.5})},
])('a review that $name is dropped, and its item stays', async ({value}) => {
  serveInbox(() => inboxBody([itemJson({title: 'kept', latestReview: value})]))

  const inbox = await loadInbox()

  expect(titles(inbox)).toEqual(['kept'])
  expect(inbox.items[0]?.latestReview).toBeUndefined()
})

test.each([
  {name: 'true', body: {items: [], isTruncated: true}, isTruncated: true},
  {name: 'false', body: {items: [], isTruncated: false}, isTruncated: false},
  {name: 'missing', body: {items: []}, isTruncated: false},
])('isTruncated is $isTruncated when the endpoint says $name', async ({body, isTruncated}) => {
  serveInbox(() => HttpResponse.json(body))

  const inbox = await loadInbox()

  expect(inbox).toEqual({status: 'loaded', items: [], isTruncated})
})

test.each<{name: string; respond: Respond; status: InboxItemsState['status']}>([
  {
    name: 'a 401 answer',
    respond: () => HttpResponse.json({reason: 'sign-in-again'}, {status: 401}),
    status: 'sign-in-again',
  },
  {name: 'a 429 answer', respond: () => HttpResponse.json({}, {status: 429}), status: 'error'},
  {name: 'a 502 answer', respond: () => HttpResponse.json({}, {status: 502}), status: 'error'},
  {name: 'a body with no item list', respond: () => HttpResponse.json({}), status: 'error'},
  {name: 'a body that is not JSON', respond: () => HttpResponse.text('<html>'), status: 'error'},
  {name: 'a failed request', respond: () => HttpResponse.error(), status: 'error'},
])('$name gives the status $status and no items', async ({respond, status}) => {
  serveInbox(respond)

  const inbox = await loadInbox()

  expect(inbox).toEqual({status, items: [], isTruncated: false})
})

test('a disabled inbox stays idle and sends no request', async () => {
  const respond = serveInbox()

  const {result} = renderHook(() => useInboxItems(false))
  onTestFinished(cleanup)

  await settle()
  expect(result.current).toEqual({status: 'idle', items: [], isTruncated: false})
  expect(respond).not.toHaveBeenCalled()
})

test('the first load shows the loading status', async () => {
  serveInbox(() => new Promise(() => {}))

  const {result} = renderHook(() => useInboxItems(true))
  onTestFinished(cleanup)

  await waitFor(() => {
    expect(result.current).toEqual({status: 'loading', items: [], isTruncated: false})
  })
})

test('a focus before the reload gap ends sends no request', async () => {
  const clock = controlClock()
  const respond = serveInbox(() => titled('first'))
  await mountLoaded()

  clock.advance(FOCUS_RELOAD_GAP_MS - 1)
  refocusWindow()

  await settle()
  expect(respond).toHaveBeenCalledTimes(1)
})

test('a focus after the reload gap loads the list again', async () => {
  const clock = controlClock()
  const respond = serveInbox(
    () => titled('first'),
    () => titled('second'),
  )
  const {result} = await mountLoaded()

  clock.advance(FOCUS_RELOAD_GAP_MS)
  refocusWindow()

  await waitFor(() => {
    expect(titles(result.current)).toEqual(['second'])
  })
  expect(respond).toHaveBeenCalledTimes(2)
})

test('during a reload the loaded list stays', async () => {
  const clock = controlClock()
  let finishReload!: (response: Response) => void
  const reload = new Promise<Response>((resolve) => {
    finishReload = resolve
  })
  const respond = serveInbox(
    () => titled('first'),
    () => reload,
  )
  const {result} = await mountLoaded()

  clock.advance(FOCUS_RELOAD_GAP_MS)
  refocusWindow()

  await waitFor(() => {
    expect(respond).toHaveBeenCalledTimes(2)
  })
  expect(result.current.status).toBe('loaded')
  expect(titles(result.current)).toEqual(['first'])

  finishReload(titled('second'))
  await waitFor(() => {
    expect(titles(result.current)).toEqual(['second'])
  })
})

test('a failed reload keeps the loaded list', async () => {
  const clock = controlClock()
  const respond = serveInbox(
    () => titled('first'),
    () => HttpResponse.json({}, {status: 502}),
  )
  const {result} = await mountLoaded()

  clock.advance(FOCUS_RELOAD_GAP_MS)
  refocusWindow()

  await waitFor(() => {
    expect(respond).toHaveBeenCalledTimes(2)
  })
  await settle()
  expect(result.current.status).toBe('loaded')
  expect(titles(result.current)).toEqual(['first'])
})

test('a focus during a reload does not start another request', async () => {
  const clock = controlClock()
  const respond = serveInbox(
    () => titled('first'),
    () => new Promise(() => {}),
  )
  await mountLoaded()

  clock.advance(FOCUS_RELOAD_GAP_MS)
  refocusWindow()
  clock.advance(FOCUS_RELOAD_GAP_MS)
  refocusWindow()

  await settle()
  expect(respond).toHaveBeenCalledTimes(2)
})
