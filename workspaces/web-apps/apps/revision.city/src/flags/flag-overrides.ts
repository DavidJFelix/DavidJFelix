import {isRecord} from '@/lib/json-read'
import type {FlagDefinitions, FlagName} from './flags'

export const FLAG_OVERRIDES_COOKIE = 'flag-overrides'

export type FlagOverrides = Readonly<Partial<Record<FlagName, boolean>>>

export function encodeFlagOverrides(overrides: FlagOverrides): string {
  return encodeURIComponent(JSON.stringify(overrides))
}

interface DecodeFlagOverridesParams<Name extends string> {
  value: string | undefined
  definitions: FlagDefinitions<Name>
}

// The visitor writes this cookie, so it can hold anything.
export function decodeFlagOverrides<Name extends string>({
  value,
  definitions,
}: DecodeFlagOverridesParams<Name>): ReadonlyMap<Name, boolean> {
  if (value === undefined) {
    return new Map()
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(decodeURIComponent(value))
  } catch {
    return new Map()
  }
  if (!isRecord(parsed)) {
    return new Map()
  }
  return new Map(
    Object.entries(parsed).filter(
      (entry): entry is [Name, boolean] =>
        Object.hasOwn(definitions, entry[0]) && typeof entry[1] === 'boolean',
    ),
  )
}
