import {createStoreLogic, type StoreFromStoreLogicCreator} from '@xstate/store'
import * as z from 'zod/mini'

import {EMPTY_INBOX_FILTERS, type InboxFilters} from '@/inbox/lib/inbox-filters'
import {INBOX_REASONS} from '@/inbox/lib/inbox-item'

const inboxReasonSchema = z.enum(INBOX_REASONS)

const nameListSchema = z.readonly(z.array(z.string()))

const inboxFiltersSchema = z.object({
  query: z.string(),
  repositoryFullNames: nameListSchema,
  authorLogins: nameListSchema,
  assigneeLogins: nameListSchema,
  requestedReviewers: nameListSchema,
  reasons: z.readonly(z.array(inboxReasonSchema)),
  areDraftsHidden: z.boolean(),
}) satisfies z.ZodMiniType<InboxFilters>

const inboxFiltersEventSchemas = {
  queryChanged: z.object({query: z.string()}),
  repositoryToggled: z.object({repositoryFullName: z.string()}),
  authorToggled: z.object({authorLogin: z.string()}),
  assigneeToggled: z.object({assigneeLogin: z.string()}),
  requestedReviewerToggled: z.object({requestedReviewer: z.string()}),
  reasonToggled: z.object({reason: inboxReasonSchema}),
  draftsHiddenChanged: z.object({areDraftsHidden: z.boolean()}),
  cleared: z.object({}),
}

// The filters ignore letter case, so a value in another letter case turns the picked value off.
function toggled<Value extends string>(values: readonly Value[], value: Value): Value[] {
  const kept = values.filter((picked) => picked.toLowerCase() !== value.toLowerCase())
  return kept.length < values.length ? kept : [...values, value]
}

export const inboxFiltersLogic = createStoreLogic({
  schemas: {context: inboxFiltersSchema, events: inboxFiltersEventSchemas},
  context: EMPTY_INBOX_FILTERS,
  on: {
    queryChanged: (context, {query}) => ({...context, query}),
    repositoryToggled: (context, {repositoryFullName}) => ({
      ...context,
      repositoryFullNames: toggled(context.repositoryFullNames, repositoryFullName),
    }),
    authorToggled: (context, {authorLogin}) => ({
      ...context,
      authorLogins: toggled(context.authorLogins, authorLogin),
    }),
    assigneeToggled: (context, {assigneeLogin}) => ({
      ...context,
      assigneeLogins: toggled(context.assigneeLogins, assigneeLogin),
    }),
    requestedReviewerToggled: (context, {requestedReviewer}) => ({
      ...context,
      requestedReviewers: toggled(context.requestedReviewers, requestedReviewer),
    }),
    reasonToggled: (context, {reason}) => ({...context, reasons: toggled(context.reasons, reason)}),
    draftsHiddenChanged: (context, {areDraftsHidden}) => ({...context, areDraftsHidden}),
    cleared: () => EMPTY_INBOX_FILTERS,
  },
})

export type InboxFiltersStore = StoreFromStoreLogicCreator<typeof inboxFiltersLogic>
