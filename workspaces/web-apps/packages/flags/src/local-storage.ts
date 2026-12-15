import type {FlagOverrideStore} from './flags'

interface LocalStorageOverrideStoreOptions {
  key?: string
  storage?: Storage
}

/**
 * Keeps flag overrides in local storage, by default under `flag-overrides`. Give `sessionStorage`
 * as `storage` to keep them for the tab only. A server never sees this storage, so a server render
 * uses the defaults. Send the overrides to a server with `createFlagFetch`, or use the store in a
 * page that renders in the browser only.
 */
export function localStorageOverrideStore({
  key = 'flag-overrides',
  storage = globalThis.localStorage,
}: LocalStorageOverrideStoreOptions = {}): FlagOverrideStore {
  return {
    read: () => Promise.resolve(storage.getItem(key) ?? undefined),
    write: (value) => {
      if (value === undefined) {
        storage.removeItem(key)
      } else {
        storage.setItem(key, value)
      }
      return Promise.resolve()
    },
  }
}
