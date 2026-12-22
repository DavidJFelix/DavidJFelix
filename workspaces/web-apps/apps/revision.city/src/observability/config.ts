// A production build has no CLOUDFLARE_ENV, so a blank deploy environment is production.
export function resolveSentryEnvironment(deployEnv: string | undefined): string {
  return deployEnv?.trim() || 'production'
}
