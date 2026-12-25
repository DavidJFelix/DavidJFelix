import {createFileRoute} from '@tanstack/react-router'
import {createIsomorphicFn} from '@tanstack/react-start'
import {setResponseStatus} from '@tanstack/react-start/server'

import diffsCss from '@/diffs/diffs.css?url'
import {readSignInRateLimit} from '@/sign-in/lib/rate-limit'
import {RateLimitedPage} from '@/sign-in/rate-limited-page'
import {site} from '@/site'

const answerServiceUnavailable = createIsomorphicFn().server(() => {
  setResponseStatus(503)
})

export const Route = createFileRoute('/sign-in-rate-limited')({
  validateSearch: readSignInRateLimit,
  // Not in a server handler: the router's redirect to the canonical address must keep its status.
  loader: () => {
    answerServiceUnavailable()
  },
  headers: ({match}): Record<string, string> => {
    const {retryAfterSeconds} = match.search
    return retryAfterSeconds === undefined ? {} : {'Retry-After': String(retryAfterSeconds)}
  },
  head: () => ({
    meta: [{title: `Sign-in didn’t finish · ${site.title}`}, {name: 'robots', content: 'noindex'}],
    links: [{rel: 'stylesheet', href: diffsCss}],
  }),
  component: SignInRateLimitedRoute,
})

function SignInRateLimitedRoute() {
  return <RateLimitedPage {...Route.useSearch()} />
}
