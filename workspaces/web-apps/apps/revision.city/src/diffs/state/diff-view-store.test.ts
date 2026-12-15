import {expect, test} from 'vitest'

import {type DiffView, diffViewLogic} from './diff-view-store'

function createDiffViewStore() {
  return diffViewLogic.createStore()
}

test('the diff window starts on the full diff with the symbol reads off', () => {
  expect(createDiffViewStore().getSnapshot().context).toEqual({
    activeView: 'full',
    status: 'semanticUnopened',
  })
})

test('the first open of the semantic diff starts the symbol reads', () => {
  const store = createDiffViewStore()

  store.trigger.viewOpened({view: 'semantic'})

  expect(store.getSnapshot().context).toEqual({activeView: 'semantic', status: 'semanticOpened'})
})

test('going back to the full diff keeps the symbol reads on', () => {
  const store = createDiffViewStore()
  store.trigger.viewOpened({view: 'semantic'})

  store.trigger.viewOpened({view: 'full'})

  expect(store.getSnapshot().context).toEqual({activeView: 'full', status: 'semanticOpened'})
})

test.each<{name: string; opened: readonly DiffView[]; view: DiffView}>([
  {name: 'the full diff at the start', opened: [], view: 'full'},
  {name: 'the semantic diff', opened: ['semantic'], view: 'semantic'},
  {name: 'the full diff after the semantic diff', opened: ['semantic', 'full'], view: 'full'},
])('opening $name again changes nothing', ({opened, view}) => {
  const store = createDiffViewStore()
  for (const openedView of opened) {
    store.trigger.viewOpened({view: openedView})
  }

  expect(store.can.viewOpened({view})).toBe(false)
})

test.each<{name: string; opened: readonly DiffView[]}>([
  {name: 'the semantic diff is open', opened: ['semantic']},
  {name: 'the visitor went back to the full diff', opened: ['semantic', 'full']},
])('a new load of the diff after $name starts again on the full diff', ({opened}) => {
  const store = createDiffViewStore()
  for (const openedView of opened) {
    store.trigger.viewOpened({view: openedView})
  }

  store.trigger.diffLoadStarted()

  expect(store.getSnapshot().context).toEqual(createDiffViewStore().getSnapshot().context)
})
