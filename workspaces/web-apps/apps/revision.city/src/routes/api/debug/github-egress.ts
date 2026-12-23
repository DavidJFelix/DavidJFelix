import {createFileRoute} from '@tanstack/react-router'
import {createAppJwt} from '@/reviews/lib/github-app-auth'

// Throwaway probe for the github.com 429 investigation. Never merge.
// Each round sends, at the same moment, two IP echo requests and three
// github.com requests, and reports status, time and every response header.

const BODY_START_LENGTH = 300
const MAX_ROUNDS = 40

interface ProbeTarget {
  name: string
  url: string
  init?: RequestInit
}

interface ProbeResult {
  name: string
  status?: number
  ms: number
  headers?: Record<string, string>
  bodyStart?: string
  error?: string
}

const JUNK_GRANT = new URLSearchParams({
  client_id: 'Iv1.0000000000000000',
  client_secret: '0000000000000000000000000000000000000000',
  code: '00000000000000000000',
})

function appTargets(): ProbeTarget[] {
  const clientId = process.env.GITHUB_APP_CLIENT_ID ?? ''
  const clientSecret = process.env.GITHUB_APP_CLIENT_SECRET ?? ''
  const code = '00000000000000000000'
  return [
    {
      name: 'github token form app',
      url: 'https://github.com/login/oauth/access_token',
      init: {
        method: 'POST',
        headers: {Accept: 'application/json', 'User-Agent': 'revision.city'},
        body: new URLSearchParams({client_id: clientId, client_secret: clientSecret, code}),
      },
    },
    {
      name: 'github token basic app',
      url: 'https://github.com/login/oauth/access_token',
      init: {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'revision.city',
          Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
        },
        body: new URLSearchParams({code}),
      },
    },
    {
      name: 'api pull app basic',
      url: 'https://api.github.com/repos/DavidJFelix/DavidJFelix/pulls/1239',
      init: {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'revision.city',
          Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
        },
      },
    },
    {
      name: 'api pull anonymous',
      url: 'https://api.github.com/repos/DavidJFelix/DavidJFelix/pulls/1239',
      init: {headers: {Accept: 'application/vnd.github+json', 'User-Agent': 'revision.city'}},
    },
  ]
}

const DIFF_URL = 'https://github.com/DavidJFelix/DavidJFelix/pull/1239.diff'
const BROWSER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const TARGETS: ProbeTarget[] = [
  {name: 'diff no agent', url: DIFF_URL, init: {redirect: 'manual'}},
  {
    name: 'diff browser agent',
    url: DIFF_URL,
    init: {headers: {'User-Agent': BROWSER_AGENT}, redirect: 'manual'},
  },
  {
    name: 'diff other agent',
    url: DIFF_URL,
    init: {headers: {'User-Agent': 'probe-7f3a'}, redirect: 'manual'},
  },
  {
    name: 'token form browser agent',
    url: 'https://github.com/login/oauth/access_token',
    init: {
      method: 'POST',
      headers: {Accept: 'application/json', 'User-Agent': BROWSER_AGENT},
      body: JUNK_GRANT,
    },
  },
  {name: 'echo httpbin', url: 'https://httpbin.org/get'},
  {name: 'echo ifconfig', url: 'https://ifconfig.me/all.json'},
  {
    name: 'github token form',
    url: 'https://github.com/login/oauth/access_token',
    init: {
      method: 'POST',
      headers: {Accept: 'application/json', 'User-Agent': 'revision.city'},
      body: JUNK_GRANT,
    },
  },
  {
    name: 'github robots',
    url: 'https://github.com/robots.txt',
    init: {headers: {'User-Agent': 'revision.city'}},
  },
  {
    name: 'github diff',
    url: 'https://github.com/DavidJFelix/DavidJFelix/pull/1239.diff',
    init: {headers: {'User-Agent': 'revision.city'}, redirect: 'manual'},
  },
]

async function probe({name, url, init}: ProbeTarget): Promise<ProbeResult> {
  const started = performance.now()
  try {
    const response = await fetch(url, init)
    const text = await response.text()
    return {
      name,
      status: response.status,
      ms: Math.round(performance.now() - started),
      headers: Object.fromEntries([...response.headers].filter(([key]) => key !== 'set-cookie')),
      bodyStart: text.slice(0, BODY_START_LENGTH),
    }
  } catch (error) {
    return {name, ms: Math.round(performance.now() - started), error: String(error)}
  }
}

const API_HEADERS = {Accept: 'application/vnd.github+json', 'User-Agent': 'revision.city'}

// Mints an installation token from the app's private key and reads public
// pull requests of other owners with it. Returns statuses and rate limit
// headers only, never a token.
async function probeInstallationToken(): Promise<unknown> {
  const clientId = process.env.GITHUB_APP_CLIENT_ID ?? ''
  const privateKey = process.env.GITHUB_APP_PRIVATE_KEY ?? ''
  if (clientId === '' || privateKey === '') {
    return {skipped: 'no GITHUB_APP_PRIVATE_KEY on this deploy'}
  }
  const jwt = await createAppJwt({clientId, privateKey, nowSeconds: Math.floor(Date.now() / 1000)})
  const installations = await fetch('https://api.github.com/app/installations', {
    headers: {...API_HEADERS, Authorization: `Bearer ${jwt}`},
  })
  const list = await installations.json<{id: number; account?: {login?: string}}[]>()
  if (!installations.ok || list.length === 0) {
    return {installationsStatus: installations.status}
  }
  const installation = list[0]
  const minted = await fetch(
    `https://api.github.com/app/installations/${installation.id}/access_tokens`,
    {
      method: 'POST',
      headers: {...API_HEADERS, Authorization: `Bearer ${jwt}`},
      body: JSON.stringify({permissions: {metadata: 'read'}}),
    },
  )
  const {token} = await minted.json<{token?: string}>()
  if (!minted.ok || token === undefined) {
    return {mintStatus: minted.status}
  }
  const reads = await Promise.all(
    [
      '/repos/oven-sh/bun/pulls/30412',
      '/repos/nodejs/node/pulls/59805',
      '/repos/ghostty-org/ghostty/pulls/12291',
    ].map(async (path) => {
      const response = await fetch(`https://api.github.com${path}`, {
        headers: {...API_HEADERS, Authorization: `Bearer ${token}`},
      })
      const pull = await response.json<{base?: {sha?: string}; head?: {sha?: string}}>()
      const compare = await fetch(
        `https://api.github.com${path.replace(/\/pulls\/\d+$/, '')}/compare/${pull.base?.sha}...${pull.head?.sha}`,
        {
          headers: {
            ...API_HEADERS,
            Accept: 'application/vnd.github.diff',
            Authorization: `Bearer ${token}`,
          },
        },
      )
      await compare.text()
      return {
        path,
        compareStatus: compare.status,
        status: response.status,
        limit: response.headers.get('x-ratelimit-limit'),
        remaining: response.headers.get('x-ratelimit-remaining'),
        resource: response.headers.get('x-ratelimit-resource'),
      }
    }),
  )
  return {installationAccount: installation.account?.login, installationCount: list.length, reads}
}

interface RoundResult {
  round: number
  at: string
  probes: ProbeResult[]
}

interface RunRoundsParams {
  round: number
  rounds: number
}

async function runRounds({round, rounds}: RunRoundsParams): Promise<RoundResult[]> {
  if (round >= rounds) {
    return []
  }
  const at = new Date().toISOString()
  const probes = await Promise.all([...TARGETS, ...appTargets()].map((target) => probe(target)))
  return [{round, at, probes}, ...(await runRounds({round: round + 1, rounds}))]
}

interface Fetcher {
  fetch: (input: string, init?: RequestInit) => Promise<Response>
}

function isFetcher(value: unknown): value is Fetcher {
  return typeof value === 'object' && value !== null && 'fetch' in value
}

// Sends the same requests once through a plain fetch() and once through the
// Gateway binding, at the same moment, to compare the two egress paths.
async function probeGateway(): Promise<unknown> {
  const {env} = await import('cloudflare:workers')
  const egress: unknown = Reflect.get(env, 'EGRESS')
  if (!isFetcher(egress)) {
    return {skipped: 'no EGRESS binding on this deploy'}
  }
  const targets = [
    {name: 'echo ifconfig', url: 'https://ifconfig.me/all.json'},
    ...TARGETS.filter(({name}) => name === 'github token form' || name === 'github diff'),
    ...appTargets().filter(({name}) => name === 'github token form app'),
  ]
  const through = async (path: string, fetcher: Fetcher): Promise<ProbeResult[]> =>
    Promise.all(
      targets.map(async ({name, url, init}) => {
        const started = performance.now()
        try {
          const response = await fetcher.fetch(url, init)
          const text = await response.text()
          return {
            name: `${path}: ${name}`,
            status: response.status,
            ms: Math.round(performance.now() - started),
            headers: Object.fromEntries(
              [...response.headers].filter(([key]) => key !== 'set-cookie'),
            ),
            bodyStart: text.slice(0, BODY_START_LENGTH),
          }
        } catch (error) {
          return {
            name: `${path}: ${name}`,
            ms: Math.round(performance.now() - started),
            error: String(error),
          }
        }
      }),
    )
  const [plain, gateway] = await Promise.all([
    through('fetch', {fetch: (input, init) => fetch(input, init)}),
    through('gateway', egress),
  ])
  return {at: new Date().toISOString(), plain, gateway}
}

async function handleProbe(request: Request): Promise<Response> {
  if (new URL(request.url).searchParams.get('gateway') === '1') {
    return Response.json(await probeGateway(), {headers: {'Cache-Control': 'no-store'}})
  }
  if (new URL(request.url).searchParams.get('installation') === '1') {
    return Response.json(await probeInstallationToken(), {headers: {'Cache-Control': 'no-store'}})
  }
  const requested = Number(new URL(request.url).searchParams.get('rounds') ?? '1')
  const rounds = Math.min(Math.max(Number.isFinite(requested) ? requested : 1, 1), MAX_ROUNDS)
  const results = await runRounds({round: 0, rounds})
  return Response.json({colo: request.cf?.colo, results}, {headers: {'Cache-Control': 'no-store'}})
}

export const Route = createFileRoute('/api/debug/github-egress')({
  server: {
    handlers: {
      GET: ({request}) => handleProbe(request),
    },
  },
})
