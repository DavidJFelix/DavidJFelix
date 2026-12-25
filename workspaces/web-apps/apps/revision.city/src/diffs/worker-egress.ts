import type {EgressBindings} from './lib/github-token-exchange'

export async function readWorkerEgress(): Promise<EgressBindings> {
  // Dynamic import: `cloudflare:workers` only resolves in the workerd SSR environment.
  const {env} = await import('cloudflare:workers')
  return {LOGIN_EGRESS: env.LOGIN_EGRESS, GATEWAY_EGRESS: env.GATEWAY_EGRESS}
}
