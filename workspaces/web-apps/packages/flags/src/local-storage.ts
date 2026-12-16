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
  storage,
}: LocalStorageOverrideStoreOptions = {}): FlagOverrideStore {
  const getStorage = () => storage ?? globalThis.localStorage
  return {
    read: async () => getStorage().getItem(key) ?? undefined,
    write: async (value) => {
      if (value === undefined) {
        getStorage().removeItem(key)
      } else {
        getStorage().setItem(key, value)
      }
    },
  }
}
