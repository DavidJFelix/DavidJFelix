import {createStoreLogic, type StoreFromStoreLogicCreator} from '@xstate/store'
import * as z from 'zod/mini'

import {EMPTY_INBOX_FILTERS, type InboxFilters} from '@/inbox/lib/inbox-filters'

const inboxFiltersSchema = z.custom<InboxFilters>()

const inboxFiltersEventSchemas = {
  queryChanged: z.object({query: z.string()}),
  draftsHiddenChanged: z.object({areDraftsHidden: z.boolean()}),
  cleared: z.object({}),
}

export const inboxFiltersLogic = createStoreLogic({
  schemas: {context: inboxFiltersSchema, events: inboxFiltersEventSchemas},
  context: EMPTY_INBOX_FILTERS,
  on: {
    queryChanged: (context, {query}) => ({...context, query}),
    draftsHiddenChanged: (context, {areDraftsHidden}) => ({...context, areDraftsHidden}),
    cleared: () => EMPTY_INBOX_FILTERS,
  },
})

export type InboxFiltersStore = StoreFromStoreLogicCreator<typeof inboxFiltersLogic>
