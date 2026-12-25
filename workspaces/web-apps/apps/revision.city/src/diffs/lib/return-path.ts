import {isNullish} from './nullish'

export const DEFAULT_RETURN_PATH = '/diffs'

const RETURN_PATH_BASE = new URL('https://return-path.invalid')

// The browser resolves a link or a Location header with the URL rules. This parses the value with
// the same rules and returns only its path, query and hash, so the visitor stays on this site.
export function sanitizeReturnPath(value: string | null): string {
  if (isNullish(value) || !value.startsWith('/')) {
    return DEFAULT_RETURN_PATH
  }
  const resolved = URL.parse(value, RETURN_PATH_BASE)
  if (resolved?.origin !== RETURN_PATH_BASE.origin || resolved.pathname.startsWith('//')) {
    return DEFAULT_RETURN_PATH
  }
  return `${resolved.pathname}${resolved.search}${resolved.hash}`
}
