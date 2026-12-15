import {createStoreLogic} from '@xstate/store'
import * as z from 'zod/mini'

const diffViewSchema = z.enum(['full', 'semantic'])

// The symbol reads start at the first open of the Semantic Diff tab. Only a new diff sets the status
// back to `semanticUnopened`, so the results stay when the visitor goes back to the Full Diff tab.
const diffViewContextSchema = z.readonly(
  z.discriminatedUnion('status', [
    z.object({activeView: z.literal('full'), status: z.literal('semanticUnopened')}),
    z.object({activeView: diffViewSchema, status: z.literal('semanticOpened')}),
  ]),
)

const diffViewEventSchemas = {
  viewOpened: z.object({view: diffViewSchema}),
  // A new diff starts to load (a new path or a retry): back to the first context.
  diffLoadStarted: z.object({}),
}

export type DiffView = z.infer<typeof diffViewSchema>

type DiffViewContext = z.infer<typeof diffViewContextSchema>

function createDiffViewContext(): DiffViewContext {
  return {activeView: 'full', status: 'semanticUnopened'}
}

export const diffViewLogic = createStoreLogic({
  schemas: {context: diffViewContextSchema, events: diffViewEventSchemas},
  context: createDiffViewContext,
  on: {
    // Before the first open of the Semantic Diff tab, the active view is always `full`. So a change
    // of view opens the Semantic Diff tab or comes back from it, and the status is `semanticOpened`.
    viewOpened: (context, {view}): DiffViewContext | undefined =>
      view === context.activeView ? undefined : {activeView: view, status: 'semanticOpened'},
    diffLoadStarted: createDiffViewContext,
  },
})
