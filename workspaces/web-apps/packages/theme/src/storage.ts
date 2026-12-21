import * as z from 'zod/mini'
import {type ThemeMode, themeModeSchema} from './schema'

/**
 * Reads the theme mode that `localStorage` holds under `storageKey`.
 *
 * Returns `null` when no mode is saved or storage is unavailable (private mode, denied access, SSR).
 * A stored value outside the theme contract is a parse error: the function logs it with
 * `console.warn`, tries to remove the value so that later reads start clean, and returns `null`.
 */
export function readStoredThemeMode(storageKey: string): ThemeMode | null {
  let stored: string | null | undefined
  try {
    stored = globalThis.localStorage?.getItem(storageKey)
  } catch {
    return null
  }
  if (stored === null || stored === undefined) {
    return null
  }
  const parsed = themeModeSchema.safeParse(stored)
  if (parsed.success) {
    return parsed.data
  }
  console.warn(
    `Removed the invalid theme mode ${JSON.stringify(stored)} from localStorage "${storageKey}": ${z.prettifyError(parsed.error)}`,
  )
  try {
    globalThis.localStorage?.removeItem(storageKey)
  } catch {
    // Storage refused the write, so the next read finds the same value and handles it again.
  }
  return null
}
