import {parseCookies} from '@/lib/cookies'
import {decodeFlagOverrides, FLAG_OVERRIDES_COOKIE} from './flag-overrides'
import {
  FLAGS,
  type FlagDefinitions,
  type FlagEnvironment,
  type FlagName,
  flagNamesOf,
} from './flags'

interface ToFlagEnvironmentParams {
  isDevServer: boolean
  deployEnv: string | undefined
}

// The `dev` wrangler environment builds the dev worker and the pull request
// previews. Every other build is production, also when `vite preview` serves
// it on this computer.
export function toFlagEnvironment({
  isDevServer,
  deployEnv,
}: ToFlagEnvironmentParams): FlagEnvironment {
  if (isDevServer) {
    return 'local'
  }
  if (deployEnv === 'dev') {
    return 'preview'
  }
  return 'production'
}

interface EvaluateFlagsParams<Name extends string> {
  definitions: FlagDefinitions<Name>
  environment: FlagEnvironment
  overrides: ReadonlyMap<Name, boolean>
}

export function evaluateFlags<Name extends string>({
  definitions,
  environment,
  overrides,
}: EvaluateFlagsParams<Name>): ReadonlySet<Name> {
  return new Set(
    flagNamesOf(definitions).filter(
      (name) => overrides.get(name) ?? definitions[name].defaults[environment],
    ),
  )
}

interface ResolveFlagsParams {
  request: Request
}

export function resolveFlags({request}: ResolveFlagsParams): ReadonlySet<FlagName> {
  return evaluateFlags({
    definitions: FLAGS,
    environment: toFlagEnvironment({
      isDevServer: import.meta.env.DEV,
      deployEnv: import.meta.env.VITE_PUBLIC_DEPLOY_ENV,
    }),
    overrides: decodeFlagOverrides({
      value: parseCookies(request.headers.get('cookie')).get(FLAG_OVERRIDES_COOKIE),
      definitions: FLAGS,
    }),
  })
}
