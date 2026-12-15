import {type FlagEnvironment, resolveFlags as resolveFlagsOf} from '@davidjfelix/flags'
import {fromCookie} from '@davidjfelix/flags/cookie'
import {FLAGS, type FlagName} from './flags'

interface ToFlagEnvironmentParams {
  isDevServer: boolean
  deployEnv: string | undefined
}

// The `dev` build mode builds the dev worker and the pull request previews.
// Every other build is production, also when `vite preview` serves it on this
// computer.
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

const FLAG_OVERRIDE_SOURCES = [fromCookie()]

export function resolveFlags({request}: ResolveFlagsParams): readonly FlagName[] {
  return resolveFlagsOf({
    request,
    definitions: FLAGS,
    environment: readFlagEnvironment(),
    sources: FLAG_OVERRIDE_SOURCES,
  })
}
