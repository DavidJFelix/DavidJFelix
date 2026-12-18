// Cloudflare Access support for the preview probes. A worker whose workers.dev
// hostname sits behind Access (onvibes.org) answers every unauthenticated
// request with a 302 to the account's Access login page -- a 200 HTML document
// once followed, which would wave the smoke checks through and leave
// Playwright staring at a login form. accessHeaders gives the service-token
// headers Access accepts in place of a browser login, read from
// CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET (repo secrets, plumbed through
// .depot/actions/preview-wrangler). Empty when unset, so hosts without Access
// see no difference. Callers send them through `fetchSameOrigin` from
// @davidjfelix/smoke, which keeps them on the host's origin and names a
// redirect to the login page.

// The index signature lets process.env pass as an AccessEnv.
export interface AccessEnv {
  readonly [name: string]: string | undefined
  readonly CF_ACCESS_CLIENT_ID?: string
  readonly CF_ACCESS_CLIENT_SECRET?: string
}

export function accessHeaders(env: AccessEnv): Record<string, string> {
  const id = env.CF_ACCESS_CLIENT_ID
  const secret = env.CF_ACCESS_CLIENT_SECRET
  if (!id || !secret) {
    return {}
  }
  return {'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': secret}
}
