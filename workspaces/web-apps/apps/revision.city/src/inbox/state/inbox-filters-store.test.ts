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
  {
    event: {type: 'repositoryToggled', repositoryFullName: 'acme/web'},
    change: {repositoryFullNames: ['acme/web']},
  },
  {event: {type: 'authorToggled', authorLogin: 'alice'}, change: {authorLogins: ['alice']}},
  {event: {type: 'assigneeToggled', assigneeLogin: 'bob'}, change: {assigneeLogins: ['bob']}},
  {
    event: {type: 'requestedReviewerToggled', requestedReviewer: 'acme/core'},
    change: {requestedReviewers: ['acme/core']},
  },
  {event: {type: 'reasonToggled', reason: 'owned'}, change: {reasons: ['owned']}},
  {event: {type: 'draftsHiddenChanged', areDraftsHidden: true}, change: {areDraftsHidden: true}},
])('$event.type changes only its filter', ({event, change}) => {
  const store = inboxFiltersLogic.createStore()

  store.send(event)

  expect(store.getSnapshot().context).toEqual({...EMPTY_INBOX_FILTERS, ...change})
})

test('a toggle adds a second value after the first', () => {
  const store = inboxFiltersLogic.createStore()
  store.trigger.reasonToggled({reason: 'watched'})

  store.trigger.reasonToggled({reason: 'assigned'})

  expect(store.getSnapshot().context.reasons).toEqual(['watched', 'assigned'])
})

test.each([
  {name: 'the same letter case', value: 'acme/web'},
  {name: 'another letter case', value: 'ACME/Web'},
])('a toggle of a picked value in $name turns only that value off', ({value}) => {
  const store = inboxFiltersLogic.createStore()
  store.trigger.repositoryToggled({repositoryFullName: 'acme/web'})
  store.trigger.repositoryToggled({repositoryFullName: 'labs/api'})

  store.trigger.repositoryToggled({repositoryFullName: value})

  expect(store.getSnapshot().context.repositoryFullNames).toEqual(['labs/api'])
})

test('a toggle of a picked requested reviewer in another letter case turns it off', () => {
  const store = inboxFiltersLogic.createStore()
  store.trigger.requestedReviewerToggled({requestedReviewer: 'dave'})
  store.trigger.requestedReviewerToggled({requestedReviewer: 'Acme/Core'})

  store.trigger.requestedReviewerToggled({requestedReviewer: 'acme/core'})

  expect(store.getSnapshot().context.requestedReviewers).toEqual(['dave'])
})

test('a clear removes every filter', () => {
  const store = inboxFiltersLogic.createStore()
  store.trigger.queryChanged({query: 'login'})
  store.trigger.authorToggled({authorLogin: 'alice'})
  store.trigger.assigneeToggled({assigneeLogin: 'bob'})
  store.trigger.requestedReviewerToggled({requestedReviewer: 'acme/core'})
  store.trigger.draftsHiddenChanged({areDraftsHidden: true})

  store.trigger.cleared()

  expect(store.getSnapshot().context).toEqual(EMPTY_INBOX_FILTERS)
})
