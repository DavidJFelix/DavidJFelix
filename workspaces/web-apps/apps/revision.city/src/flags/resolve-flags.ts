import {type FlagEnvironment, resolveFlags as resolveFlagsOf} from '@davidjfelix/flags'
import {FLAGS, type FlagName} from './flags'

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

export function readFlagEnvironment(): FlagEnvironment {
  return toFlagEnvironment({
    isDevServer: import.meta.env.DEV,
    deployEnv: import.meta.env.VITE_PUBLIC_DEPLOY_ENV,
  })
}

interface ResolveFlagsParams {
  request: Request
}

export function resolveFlags({request}: ResolveFlagsParams): ReadonlySet<FlagName> {
  return resolveFlagsOf({request, definitions: FLAGS, environment: readFlagEnvironment()})
}
