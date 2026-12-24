import {sanitizeReturnPath} from '@/diffs/lib/return-path'

export const SIGN_IN_RATE_LIMITED_PATH = '/sign-in-rate-limited'

export interface SignInRateLimit {
  returnTo: string
  retryAfterSeconds?: number
}

export function getSignInRateLimitedURL({returnTo, retryAfterSeconds}: SignInRateLimit): string {
  const search = new URLSearchParams({returnTo})
  if (retryAfterSeconds !== undefined) {
    search.set('retryAfterSeconds', String(retryAfterSeconds))
  }
  return `${SIGN_IN_RATE_LIMITED_PATH}?${search}`
}

// The router merges this result over the raw search, so an invalid value must become `undefined`.
// A missing key keeps the raw value.
export function readSignInRateLimit(search: Record<string, unknown>): SignInRateLimit {
  return {
    returnTo: sanitizeReturnPath(typeof search.returnTo === 'string' ? search.returnTo : null),
    retryAfterSeconds: readRetryAfterSeconds(search.retryAfterSeconds),
  }
}

export function readRetryAfterSeconds(value: unknown): number | undefined {
  const seconds = Number(value)
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined
}

const MINUTES = new Intl.NumberFormat('en', {style: 'unit', unit: 'minute', unitDisplay: 'long'})

export function formatRetryAdvice(retryAfterSeconds: number | undefined): string {
  return retryAfterSeconds === undefined
    ? 'Try again in a few minutes.'
    : `Try again in about ${MINUTES.format(Math.ceil(retryAfterSeconds / 60))}.`
}
