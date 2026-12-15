/** The places where an app runs: the dev server, a pull request preview, and production. */
export type FlagEnvironment = 'local' | 'preview' | 'production'

/** One flag of an app: what it turns on, and whether it is on by default in each environment. */
export interface FlagDefinition {
  readonly description: string
  readonly defaults: Readonly<Record<FlagEnvironment, boolean>>
}

/**
 * The flag list of an app, by flag name. Declare it `as const satisfies FlagDefinitions<string>`,
 * so that `keyof typeof` the list gives the type of the flag names.
 */
export type FlagDefinitions<Name extends string> = Readonly<Record<Name, FlagDefinition>>

/** The on or off value that a visitor sets for some flags, which wins over their defaults. */
export type FlagOverrides<Name extends string> = Readonly<Partial<Record<Name, boolean>>>

/** The name of the cookie that holds the flag overrides of a visitor. */
export const FLAG_OVERRIDES_COOKIE = 'flag-overrides'

/** Gives the names of a flag list, in the order of the list. */
export function flagNamesOf<Name extends string>(definitions: FlagDefinitions<Name>): Name[] {
  return Object.keys(definitions).filter((key): key is Name => Object.hasOwn(definitions, key))
}

/**
 * Gives the value of the `flag-overrides` cookie for some overrides. Give the flag name type, as in
 * `encodeFlagOverrides<FlagName>({...})`, so that the type checker finds a wrong name.
 */
export function encodeFlagOverrides<Name extends string>(
  overrides: FlagOverrides<Name> | ReadonlyMap<Name, boolean>,
): string {
  return encodeURIComponent(
    JSON.stringify(overrides instanceof Map ? Object.fromEntries(overrides) : overrides),
  )
}

interface DecodeFlagOverridesParams<Name extends string> {
  value: string | undefined
  definitions: FlagDefinitions<Name>
}

/**
 * Reads the value of the `flag-overrides` cookie. The visitor writes the cookie, so it can hold
 * anything. Only a flag of the list with a true or false value counts. A value that does not parse
 * gives no overrides.
 */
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
  if (typeof parsed !== 'object' || parsed === null) {
    return new Map()
  }
  return new Map(
    Object.entries(parsed).filter(
      (entry): entry is [Name, boolean] =>
        Object.hasOwn(definitions, entry[0]) && typeof entry[1] === 'boolean',
    ),
  )
}

interface WithFlagOverrideParams<Name extends string> {
  overrides: ReadonlyMap<Name, boolean>
  name: Name
  isOn: boolean
  isOnByDefault: boolean
}

/**
 * Gives the overrides with a new value for one flag. An override that matches the default goes
 * away, so the flag follows a later change to its default.
 */
export function withFlagOverride<Name extends string>({
  overrides,
  name,
  isOn,
  isOnByDefault,
}: WithFlagOverrideParams<Name>): ReadonlyMap<Name, boolean> {
  const next = new Map(overrides)
  if (isOn === isOnByDefault) {
    next.delete(name)
  } else {
    next.set(name, isOn)
  }
  return next
}

interface EvaluateFlagsParams<Name extends string> {
  definitions: FlagDefinitions<Name>
  environment: FlagEnvironment
  overrides: ReadonlyMap<Name, boolean>
}

/**
 * Gives the flags that are on, in the order of the flag list: the override of a flag when there is
 * one, else its default.
 */
export function evaluateFlags<Name extends string>({
  definitions,
  environment,
  overrides,
}: EvaluateFlagsParams<Name>): readonly Name[] {
  return flagNamesOf(definitions).filter(
    (name) => overrides.get(name) ?? definitions[name].defaults[environment],
  )
}

interface ResolveFlagsParams<Name extends string> {
  request: Request
  definitions: FlagDefinitions<Name>
  environment: FlagEnvironment
}

/**
 * Gives the flags that are on for one request, from the defaults of the environment and the
 * `flag-overrides` cookie of the request. It makes no network call. The result is a list, so a
 * server loader can send it to the page, and `FlagsProvider` takes it as it is.
 */
export function resolveFlags<Name extends string>({
  request,
  definitions,
  environment,
}: ResolveFlagsParams<Name>): readonly Name[] {
  return evaluateFlags({
    definitions,
    environment,
    overrides: decodeFlagOverrides({
      value: readCookie({header: request.headers.get('cookie'), name: FLAG_OVERRIDES_COOKIE}),
      definitions,
    }),
  })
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
