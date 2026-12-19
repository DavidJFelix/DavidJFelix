// Pre-merge smoke gate: boots the built worker under workerd with `wrangler dev` and checks each
// route with the shared contract of @davidjfelix/smoke, then the chat endpoint (bin/smoke-checks.ts,
// which the post-deploy gate also uses). The chat agent is an echo stub, so the gate needs no
// credentials. The compatibility settings come from wrangler.toml, so the local runtime matches the
// deployed one. The `smoke` task builds first.

import {runLocalSmoke, wranglerDev} from '@davidjfelix/smoke/local'
import wrangler from '../wrangler.toml'
import {checkChat} from './smoke-checks'

const WORKER = 'dist/server/server.js'
const flags: Array<string> = wrangler.compatibility_flags ?? []

// One retry absorbs a cold first request to the chat agent.
async function checkChatWithRetry(base: string): Promise<string | null> {
  const first = await checkChat(base).catch(() => 'no answer')
  return first === null ? null : checkChat(base)
}

process.exit(
  await runLocalSmoke({
    boot: (port) =>
      wranglerDev({
        port,
        args: [
          WORKER,
          '--assets',
          'dist/client',
          '--compatibility-date',
          wrangler.compatibility_date,
          ...(flags.length > 0 ? ['--compatibility-flags', flags.join(',')] : []),
        ],
      }),
    port: 4383,
    routes: ['/'],
    buildOutput: WORKER,
    checks: [{name: 'the chat endpoint echoes the message', run: checkChatWithRetry}],
  }),
)
