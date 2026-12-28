// Post-deploy gate: calls the running proxy as a Worker does, through the VPC Service and the
// tunnel. It runs on Node, because wrangler refuses remote bindings on Bun.

import {mkdtemp, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {setTimeout} from 'node:timers/promises'
import {getPlatformProxy} from 'wrangler'
import * as z from 'zod'

const VPC_SERVICE_NAME = 'github-login-egress'
const HEALTH_ATTEMPTS = 12
const RETRY_DELAY_MS = 5000

const vpcServicesSchema = z.object({
  result: z.array(z.object({name: z.string(), service_id: z.string()})),
})

const findVpcServiceId = async (): Promise<string> => {
  const {CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN} = process.env
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/connectivity/directory/services`,
    {headers: {authorization: `Bearer ${CLOUDFLARE_API_TOKEN}`}},
  )
  if (!response.ok) {
    throw new Error(`cannot list the VPC Services: HTTP ${response.status}`)
  }
  const {result} = vpcServicesSchema.parse(await response.json())
  const service = result.find(({name}) => name === VPC_SERVICE_NAME)
  if (!service) {
    throw new Error(`no VPC Service has the name ${VPC_SERVICE_NAME}`)
  }
  return service.service_id
}

const writeWranglerConfig = async (serviceId: string): Promise<string> => {
  const configPath = path.join(await mkdtemp(path.join(tmpdir(), 'check-live-')), 'wrangler.json')
  const config = {
    name: 'github-login-egress-check',
    compatibility_date: '2026-12-01',
    vpc_services: [{binding: 'LOGIN_EGRESS', service_id: serviceId, remote: true}],
  }
  await writeFile(configPath, JSON.stringify(config))
  return configPath
}

const configPath = await writeWranglerConfig(await findVpcServiceId())
const {env, dispose} = await getPlatformProxy<{LOGIN_EGRESS: {fetch: typeof fetch}}>({
  configPath,
  persist: false,
})

const describeAnswer = async (url: string, init?: RequestInit): Promise<string> => {
  try {
    const response = await env.LOGIN_EGRESS.fetch(url, init)
    return `HTTP ${response.status} from ${response.headers.get('x-login-egress')}`
  } catch (error) {
    return String(error)
  }
}

// The tunnel can still be connecting when ECS says that the service is stable.
const waitForHealth = async (attemptsLeft: number): Promise<string> => {
  const answer = await describeAnswer('http://login-egress/healthz')
  console.log(`GET /healthz: ${answer}`)
  if (answer.startsWith('HTTP 200 ') || attemptsLeft === 1) {
    return answer
  }
  await setTimeout(RETRY_DELAY_MS)
  return waitForHealth(attemptsLeft - 1)
}

const health = await waitForHealth(HEALTH_ATTEMPTS)
// No app has these credentials, so GitHub refuses them. Any answer from GitHub is a pass.
const exchange = await describeAnswer('http://login-egress/login/oauth/access_token', {
  method: 'POST',
  headers: {accept: 'application/json', 'x-exchange-id': crypto.randomUUID()},
  body: new URLSearchParams({client_id: 'check', client_secret: 'check', code: 'check'}),
})
console.log(`POST /login/oauth/access_token: ${exchange}`)
await dispose()

if (!health.startsWith('HTTP 200 ') || !exchange.endsWith(' from github')) {
  console.error('::error::a Worker cannot reach GitHub through the login egress service')
  process.exit(1)
}
