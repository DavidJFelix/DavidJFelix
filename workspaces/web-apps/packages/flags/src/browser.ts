import {
  decodeFlagOverrides,
  encodeFlagOverrides,
  FLAG_OVERRIDES_COOKIE,
  type FlagDefinitions,
  type FlagEnvironment,
  withFlagOverride,
} from './flags'

const FLAG_OVERRIDES_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000

interface SaveFlagOverrideParams<Name extends string> {
  definitions: FlagDefinitions<Name>
  environment: FlagEnvironment
  name: Name
  isOn: boolean
}

let lastSave: Promise<void> = Promise.resolve()

/**
 * Saves the value of one flag for this browser in the `flag-overrides` cookie, for a year, through
 * the Cookie Store API. A value that matches the default of the environment removes the override,
 * and the cookie goes away with the last override. Each save starts after the save before it ends,
 * so two quick saves keep both values. The server reads the cookie, so the change shows after the
 * next page load.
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
  name,
  isOn,
}: SaveFlagOverrideParams<Name>): Promise<void> {
  const cookie = await cookieStore.get(FLAG_OVERRIDES_COOKIE)
  const overrides = withFlagOverride({
    overrides: decodeFlagOverrides({value: cookie?.value, definitions}),
    name,
    isOn,
    isOnByDefault: definitions[name].defaults[environment],
  })
  if (overrides.size === 0) {
    await cookieStore.delete({name: FLAG_OVERRIDES_COOKIE, path: '/'})
    return
  }
  await cookieStore.set({
    name: FLAG_OVERRIDES_COOKIE,
    value: encodeFlagOverrides(overrides),
    path: '/',
    expires: Date.now() + FLAG_OVERRIDES_MAX_AGE_MS,
    sameSite: 'lax',
  })
}
