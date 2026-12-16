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

/** The name of the request header that holds flag overrides, as `createFlagFetch` sends it. */
export const FLAG_OVERRIDES_HEADER = 'x-flag-overrides'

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

/**
 * Reads the encoded flag overrides of a request, for example from a cookie or a header. Gives
 * `undefined` when the request has none. The `./cookie` and `./header` subpaths make sources.
 */
export type FlagOverrideSource = (request: Request) => string | undefined

/**
 * A place that keeps the encoded flag overrides of one visitor, for example a cookie or local
 * storage. `write(undefined)` removes them. An app can keep the overrides anywhere with its own
 * store; the `./cookie` and `./local-storage` subpaths make the standard ones.
 */
export interface FlagOverrideStore {
  read: () => Promise<string | undefined>
  write: (value: string | undefined) => Promise<void>
}

function mergeFlagOverrides<Name extends string>(
  overrideLists: readonly ReadonlyMap<Name, boolean>[],
): ReadonlyMap<Name, boolean> {
  const merged = new Map<Name, boolean>()
  for (const overrides of overrideLists) {
    for (const [name, isOn] of overrides) {
      if (!merged.has(name)) {
        merged.set(name, isOn)
      }
    }
  }
  return merged
}

interface ResolveFlagsParams<Name extends string> {
  request: Request
  definitions: FlagDefinitions<Name>
  environment: FlagEnvironment
  sources: readonly FlagOverrideSource[]
}

/**
 * Gives the flags that are on for one request, from the defaults of the environment and the
 * overrides that the sources read from the request. When two sources set the same flag, the first
 * source wins. It makes no network call. The result is a list, so a server loader can send it to
 * the page, and `FlagsProvider` takes it as it is.
 */
export function resolveFlags<Name extends string>({
  request,
  definitions,
  environment,
  sources,
}: ResolveFlagsParams<Name>): readonly Name[] {
  return evaluateFlags({
    definitions,
    environment,
    overrides: mergeFlagOverrides(
      sources.map((source) => decodeFlagOverrides({value: source(request), definitions})),
    ),
  })
}

interface ReadFlagOverridesParams<Name extends string> {
  definitions: FlagDefinitions<Name>
  stores: readonly FlagOverrideStore[]
}

async function readOrNothing(store: FlagOverrideStore): Promise<string | undefined> {
  try {
    return await store.read()
  } catch {
    return undefined
  }
}

/**
 * Reads the overrides of this visitor from the stores. When two stores set the same flag, the first
 * store wins. A store that fails to read gives no overrides. Give the result to `evaluateFlags` in a
 * page that renders in the browser only.
 */
export async function readFlagOverrides<Name extends string>({
  definitions,
  stores,
}: ReadFlagOverridesParams<Name>): Promise<ReadonlyMap<Name, boolean>> {
  const values = await Promise.all(stores.map(readOrNothing))
  return mergeFlagOverrides(values.map((value) => decodeFlagOverrides({value, definitions})))
}

interface SaveFlagOverrideParams<Name extends string> {
  definitions: FlagDefinitions<Name>
  environment: FlagEnvironment
  store: FlagOverrideStore
  name: Name
  isOn: boolean
}

let lastSave: Promise<void> = Promise.resolve()

/**
 * Saves the value of one flag for this visitor in a store. A value that matches the default of the
 * environment removes the override, and the store is cleared with the last override. Each save
 * starts after the save before it ends, so two quick saves keep both values. A server reads a
 * cookie only on the next request, so reload the page after a save to a cookie.
 */
export function saveFlagOverride<Name extends string>(
  params: SaveFlagOverrideParams<Name>,
): Promise<void> {
  const save = lastSave.then(() => writeFlagOverride(params))
  lastSave = save.catch(() => undefined)
  return save
}

async function writeFlagOverride<Name extends string>({
  definitions,
  environment,
  store,
  name,
  isOn,
}: SaveFlagOverrideParams<Name>): Promise<void> {
  const overrides = withFlagOverride({
    overrides: decodeFlagOverrides({value: await store.read(), definitions}),
    name,
    isOn,
    isOnByDefault: definitions[name].defaults[environment],
  })
  await store.write(overrides.size === 0 ? undefined : encodeFlagOverrides(overrides))
}
