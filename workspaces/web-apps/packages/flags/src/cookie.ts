import {FLAG_OVERRIDES_COOKIE, type FlagOverrideSource, type FlagOverrideStore} from './flags'

const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60

interface CookieOptions {
  name?: string
}

/**
 * Reads flag overrides from a cookie of the request, by default `flag-overrides`. The browser sends
 * cookies with a page load, so a server render sees these overrides.
 */
export function fromCookie({name = FLAG_OVERRIDES_COOKIE}: CookieOptions = {}): FlagOverrideSource {
  return (request) => readCookie({header: request.headers.get('cookie'), name})
}

/**
 * Keeps flag overrides in a cookie for a year, by default `flag-overrides`, through the Cookie
 * Store API. The browser sends the cookie with each request to the site, page loads included.
 */
export function cookieOverrideStore({
  name = FLAG_OVERRIDES_COOKIE,
}: CookieOptions = {}): FlagOverrideStore {
  return {
    read: async () => (await cookieStore.get(name))?.value,
    write: async (value) => {
      if (value === undefined) {
        await cookieStore.delete({name, path: '/'})
        return
      }
      await cookieStore.set({
        name,
        value,
        path: '/',
        expires: Date.now() + COOKIE_MAX_AGE_SECONDS * 1000,
        sameSite: 'lax',
      })
    },
  }
}

interface FlagOverridesSetCookieParams {
  value: string | undefined
  name?: string
}

/**
 * Gives a `Set-Cookie` header value that keeps flag overrides in a cookie for a year, or removes the
 * cookie when `value` is `undefined`. A server uses it when the browser asks the server to save the
 * overrides. Give it the value of `encodeFlagOverrides`.
 */
export function flagOverridesSetCookie({
  value,
  name = FLAG_OVERRIDES_COOKIE,
}: FlagOverridesSetCookieParams): string {
  const maxAge = value === undefined ? 0 : COOKIE_MAX_AGE_SECONDS
  return `${name}=${value ?? ''}; Path=/; Max-Age=${maxAge}; SameSite=Lax; Secure`
}

interface ReadCookieParams {
  header: string | null
  name: string
}

function readCookie({header, name}: ReadCookieParams): string | undefined {
  for (const pair of header?.split(';') ?? []) {
    const separatorIndex = pair.indexOf('=')
    if (separatorIndex > 0 && pair.slice(0, separatorIndex).trim() === name) {
      return pair.slice(separatorIndex + 1).trim()
    }
  }
  return undefined
}
