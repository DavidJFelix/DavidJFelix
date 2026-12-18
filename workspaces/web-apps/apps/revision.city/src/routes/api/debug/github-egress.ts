import {createFileRoute} from '@tanstack/react-router'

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

async function handleProbe(request: Request): Promise<Response> {
  const requested = Number(new URL(request.url).searchParams.get('rounds') ?? '1')
  const rounds = Math.min(Math.max(Number.isFinite(requested) ? requested : 1, 1), MAX_ROUNDS)
  const results: {round: number; at: string; probes: ProbeResult[]}[] = []
  for (let round = 0; round < rounds; round++) {
    const at = new Date().toISOString()
    const probes = await Promise.all([...TARGETS, ...appTargets()].map((target) => probe(target)))
    results.push({round, at, probes})
  }
  return Response.json(
    {colo: (request as {cf?: {colo?: string}}).cf?.colo, results},
    {headers: {'Cache-Control': 'no-store'}},
  )
}

export const Route = createFileRoute('/api/debug/github-egress')({
  server: {
    handlers: {
      GET: ({request}) => handleProbe(request),
    },
  },
})
