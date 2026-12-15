import {expect, test} from 'vitest'

import {
  countActiveInboxFilters,
  EMPTY_INBOX_FILTERS,
  filterInboxItems,
  type InboxFilters,
  listInboxFilterOptions,
} from './inbox-filters'
import type {InboxItem} from './inbox-item'

function inboxItem(fields: Partial<InboxItem> & Pick<InboxItem, 'number'>): InboxItem {
  return {
    owner: 'acme',
    repo: 'app',
    title: `Pull request ${fields.number}`,
    draft: false,
    assigneeLogins: [],
    requestedReviewerLogins: [],
    requestedTeamCombinedSlugs: [],
    reasons: ['watched'],
    ...fields,
  }
}

function filters(fields: Partial<InboxFilters>): InboxFilters {
  return {...EMPTY_INBOX_FILTERS, ...fields}
}

const ITEMS = [
  inboxItem({
    number: 1,
    title: 'Fix the login redirect',
    authorLogin: 'Alice',
    assigneeLogins: ['bob'],
    requestedReviewerLogins: ['dave'],
    requestedTeamCombinedSlugs: ['acme/core'],
    reasons: ['review-requested'],
  }),
  inboxItem({
    number: 2,
    repo: 'web',
    title: 'Add a dark mode',
    authorLogin: 'bob',
    draft: true,
    requestedReviewerLogins: ['carol'],
    reasons: ['assigned', 'owned'],
  }),
  inboxItem({
    number: 12,
    owner: 'labs',
    repo: 'api',
    title: 'Bump zod',
    authorLogin: 'renovate[bot]',
    assigneeLogins: ['Alice', 'carol'],
    requestedReviewerLogins: ['Dave'],
    requestedTeamCombinedSlugs: ['labs/platform'],
    reasons: ['member'],
  }),
  inboxItem({number: 30, title: 'Move the sessions table', draft: true}),
]

function filteredNumbers(fields: Partial<InboxFilters>): number[] {
  return filterInboxItems({items: ITEMS, filters: filters(fields)}).map((item) => item.number)
}

test('no filter keeps every item in its order', () => {
  expect(filteredNumbers({})).toEqual([1, 2, 12, 30])
})

interface FilterRow {
  name: string
  fields: Partial<InboxFilters>
  expected: number[]
}

test.each<FilterRow>([
  {name: 'a query word in the title', fields: {query: 'login'}, expected: [1]},
  {name: 'a query word in another letter case', fields: {query: 'LOGIN'}, expected: [1]},
  {name: 'a query of a pull request number', fields: {query: '#12'}, expected: [12]},
  {name: 'a query of owner/repo', fields: {query: 'Acme/App'}, expected: [1, 30]},
  {name: 'a query of an author login', fields: {query: 'renovate'}, expected: [12]},
  {name: 'query words found in different fields', fields: {query: 'alice login'}, expected: [1]},
  {name: 'query words where one is not found', fields: {query: 'alice dark'}, expected: []},
  {name: 'a query of only spaces', fields: {query: '   '}, expected: [1, 2, 12, 30]},
  {name: 'a query on an item with no author', fields: {query: 'sessions'}, expected: [30]},
  {name: 'one repository', fields: {repositoryFullNames: ['acme/app']}, expected: [1, 30]},
  {
    name: 'two repositories',
    fields: {repositoryFullNames: ['acme/app', 'labs/api']},
    expected: [1, 12, 30],
  },
  {
    name: 'a repository in another letter case',
    fields: {repositoryFullNames: ['ACME/App']},
    expected: [1, 30],
  },
  {name: 'one author', fields: {authorLogins: ['bob']}, expected: [2]},
  {name: 'two authors', fields: {authorLogins: ['bob', 'renovate[bot]']}, expected: [2, 12]},
  {name: 'an author in another letter case', fields: {authorLogins: ['alice']}, expected: [1]},
  {name: 'one assignee', fields: {assigneeLogins: ['carol']}, expected: [12]},
  {name: 'two assignees', fields: {assigneeLogins: ['bob', 'carol']}, expected: [1, 12]},
  {name: 'an assignee in another letter case', fields: {assigneeLogins: ['ALICE']}, expected: [12]},
  {name: 'one requested reviewer', fields: {requestedReviewers: ['carol']}, expected: [2]},
  {
    name: 'a requested reviewer in another letter case',
    fields: {requestedReviewers: ['DAVE']},
    expected: [1, 12],
  },
  {name: 'a requested team', fields: {requestedReviewers: ['labs/platform']}, expected: [12]},
  {
    name: 'a requested team in another letter case',
    fields: {requestedReviewers: ['ACME/Core']},
    expected: [1],
  },
  {
    name: 'a requested reviewer and a requested team',
    fields: {requestedReviewers: ['carol', 'labs/platform']},
    expected: [2, 12],
  },
  {name: 'one reason', fields: {reasons: ['owned']}, expected: [2]},
  {name: 'two reasons', fields: {reasons: ['review-requested', 'watched']}, expected: [1, 30]},
  {name: 'drafts hidden', fields: {areDraftsHidden: true}, expected: [1, 12]},
  {name: 'a value that no item has', fields: {authorLogins: ['nobody']}, expected: []},
  {
    name: 'a repository and hidden drafts',
    fields: {repositoryFullNames: ['acme/app'], areDraftsHidden: true},
    expected: [1],
  },
  {
    name: 'two repositories and an author',
    fields: {repositoryFullNames: ['acme/app', 'acme/web'], authorLogins: ['bob']},
    expected: [2],
  },
  {name: 'a query and a reason', fields: {query: 'acme', reasons: ['assigned']}, expected: [2]},
  {
    name: 'a requested reviewer and a repository',
    fields: {requestedReviewers: ['dave'], repositoryFullNames: ['labs/api']},
    expected: [12],
  },
  {
    name: 'every filter',
    fields: {
      query: 'bump',
      repositoryFullNames: ['labs/api'],
      authorLogins: ['renovate[bot]'],
      assigneeLogins: ['carol'],
      requestedReviewers: ['labs/platform'],
      reasons: ['member'],
      areDraftsHidden: true,
    },
    expected: [12],
  },
])('filters by $name', ({fields, expected}) => {
  expect(filteredNumbers(fields)).toEqual(expected)
})

test.each(['dave', 'labs/platform'])(
  'a query of the requested reviewer %s finds nothing',
  (query) => {
    expect(filteredNumbers({query})).toEqual([])
  },
)

test.each([
  {name: 'an author', fields: {authorLogins: ['alice']}},
  {name: 'an assignee', fields: {assigneeLogins: ['alice']}},
  {name: 'a requested reviewer', fields: {requestedReviewers: ['alice']}},
])(
  'a filter by $name drops an item with no author, assignees or requested reviewers',
  ({fields}) => {
    const item = inboxItem({number: 30})

    expect(filterInboxItems({items: [item], filters: filters(fields)})).toEqual([])
  },
)

test('the options count the pull requests for each value and sort by that number, then by name', () => {
  const items = [
    inboxItem({number: 1, repo: 'web', authorLogin: 'bob', assigneeLogins: ['Carol', 'carol']}),
    inboxItem({
      number: 2,
      authorLogin: 'Bob',
      assigneeLogins: ['dave'],
      reasons: ['owned', 'watched'],
    }),
    inboxItem({number: 3, reasons: ['review-requested', 'watched']}),
    inboxItem({
      number: 4,
      owner: 'Labs',
      repo: 'API',
      authorLogin: 'alice',
      assigneeLogins: ['carol'],
      reasons: ['owned'],
    }),
    inboxItem({number: 5, owner: 'labs', repo: 'api', authorLogin: 'alice'}),
  ]

  expect(listInboxFilterOptions(items)).toEqual({
    repositoryFullNames: [
      {value: 'acme/app', count: 2},
      {value: 'Labs/API', count: 2},
      {value: 'acme/web', count: 1},
    ],
    authorLogins: [
      {value: 'alice', count: 2},
      {value: 'bob', count: 2},
    ],
    assigneeLogins: [
      {value: 'Carol', count: 2},
      {value: 'dave', count: 1},
    ],
    requestedReviewers: [],
    reasons: [
      {value: 'review-requested', count: 1},
      {value: 'owned', count: 2},
      {value: 'watched', count: 4},
    ],
  })
})

test('the requested reviewer options hold people and teams, each counted one time for each pull request', () => {
  const items = [
    inboxItem({
      number: 1,
      requestedReviewerLogins: ['dave'],
      requestedTeamCombinedSlugs: ['acme/core'],
    }),
    inboxItem({number: 2, requestedReviewerLogins: ['Dave', 'dave']}),
    inboxItem({number: 3, requestedTeamCombinedSlugs: ['Labs/Platform']}),
    inboxItem({
      number: 4,
      requestedReviewerLogins: ['dave'],
      requestedTeamCombinedSlugs: ['labs/platform'],
    }),
    inboxItem({number: 5}),
  ]

  expect(listInboxFilterOptions(items).requestedReviewers).toEqual([
    {value: 'dave', count: 3},
    {value: 'Labs/Platform', count: 2},
    {value: 'acme/core', count: 1},
  ])
})

test('an empty inbox has no options', () => {
  expect(listInboxFilterOptions([])).toEqual({
    repositoryFullNames: [],
    authorLogins: [],
    assigneeLogins: [],
    requestedReviewers: [],
    reasons: [],
  })
})

interface CountRow {
  name: string
  fields: Partial<InboxFilters>
  expected: number
}

test.each<CountRow>([
  {name: 'no filter', fields: {}, expected: 0},
  {name: 'a query of only spaces', fields: {query: '  '}, expected: 0},
  {name: 'a query', fields: {query: 'login'}, expected: 1},
  {name: 'repositories', fields: {repositoryFullNames: ['acme/app', 'acme/web']}, expected: 1},
  {name: 'an author', fields: {authorLogins: ['alice']}, expected: 1},
  {name: 'an assignee', fields: {assigneeLogins: ['bob']}, expected: 1},
  {name: 'requested reviewers', fields: {requestedReviewers: ['dave', 'acme/core']}, expected: 1},
  {name: 'a reason', fields: {reasons: ['owned']}, expected: 1},
  {name: 'hidden drafts', fields: {areDraftsHidden: true}, expected: 1},
  {
    name: 'every filter',
    fields: {
      query: 'login',
      repositoryFullNames: ['acme/app'],
      authorLogins: ['alice'],
      assigneeLogins: ['bob'],
      requestedReviewers: ['acme/core'],
      reasons: ['owned'],
      areDraftsHidden: true,
    },
    expected: 7,
  },
])('$name counts as $expected active filters', ({fields, expected}) => {
  expect(countActiveInboxFilters(filters(fields))).toBe(expected)
})
