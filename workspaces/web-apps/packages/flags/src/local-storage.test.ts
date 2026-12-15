import {expect, test} from 'vitest'
import {localStorageOverrideStore} from './local-storage'

test('localStorageOverrideStore keeps the value in local storage by default', async () => {
  localStorage.clear()
  const store = localStorageOverrideStore()

  expect(await store.read()).toBeUndefined()
  await store.write('abc')

  expect(localStorage.getItem('flag-overrides')).toBe('abc')
  expect(await store.read()).toBe('abc')
})

test('localStorageOverrideStore removes the value from the storage and key that it gets', async () => {
  sessionStorage.setItem('mine', 'abc')
  const store = localStorageOverrideStore({key: 'mine', storage: sessionStorage})

  await store.write(undefined)

  expect(sessionStorage.getItem('mine')).toBeNull()
})
