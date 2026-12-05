import {expect, test} from 'vitest'

import {EMPTY_INBOX_FILTERS, type InboxFilters} from '@/inbox/lib/inbox-filters'

import {type InboxFiltersStore, inboxFiltersLogic} from './inbox-filters-store'

type InboxFiltersEvent = Parameters<InboxFiltersStore['send']>[0]

test('a new store holds no filters', () => {
  expect(inboxFiltersLogic.createStore().getSnapshot().context).toEqual(EMPTY_INBOX_FILTERS)
})

interface EventRow {
  event: InboxFiltersEvent
  change: Partial<InboxFilters>
}

test.each<EventRow>([
  {event: {type: 'queryChanged', query: 'login'}, change: {query: 'login'}},
  {event: {type: 'draftsHiddenChanged', areDraftsHidden: true}, change: {areDraftsHidden: true}},
])('$event.type changes only its filter', ({event, change}) => {
  const store = inboxFiltersLogic.createStore()

  store.send(event)

  expect(store.getSnapshot().context).toEqual({...EMPTY_INBOX_FILTERS, ...change})
})

test('a clear removes every filter', () => {
  const store = inboxFiltersLogic.createStore()
  store.trigger.queryChanged({query: 'login'})
  store.trigger.draftsHiddenChanged({areDraftsHidden: true})

  store.trigger.cleared()

  expect(store.getSnapshot().context).toEqual(EMPTY_INBOX_FILTERS)
})
