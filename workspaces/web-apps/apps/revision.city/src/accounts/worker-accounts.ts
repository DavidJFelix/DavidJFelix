import {drizzle} from 'drizzle-orm/d1'
import {isNullish} from '@/diffs/lib/nullish'
import {type Accounts, readAccounts} from './lib/account-session'
import {createSqliteAccountStore} from './lib/account-store'

// The accounts of this worker: its `DB` binding and the GITHUB_TOKEN_KEYS secret.
export async function readWorkerAccounts(): Promise<Accounts | undefined> {
  // Dynamic import: `cloudflare:workers` only resolves in the workerd SSR environment.
  const {env} = await import('cloudflare:workers')
  return readAccounts({
    store: isNullish(env.DB) ? undefined : createSqliteAccountStore(drizzle(env.DB)),
    tokenKeys: process.env.GITHUB_TOKEN_KEYS,
  })
}
