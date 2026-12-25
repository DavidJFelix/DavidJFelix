import {IconBrandGithub} from '@pierre/icons'
import {Link} from '@tanstack/react-router'

import {css} from 'styled-system/css'

import {SiteMark} from '@/components/site-mark'
import {getGitHubLoginURL} from '@/diffs/components/hooks/use-github-session'
import {Button} from '@/diffs/components/ui/button'
import {formatRetryAdvice, type SignInRateLimit} from './lib/rate-limit'

const pageClass = css({display: 'flex', minH: 'svh', flexDirection: 'column', alignItems: 'center'})

const mainClass = css({w: '2xl', maxW: 'screen', px: '6', py: '8'})

const homeLinkClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
  mb: '8',
  fontWeight: 'semibold',
  letterSpacing: 'tight',
})

const headingClass = css({
  mb: '3',
  fontSize: '2xl',
  lineHeight: '[2rem]',
  fontWeight: 'semibold',
  letterSpacing: 'tight',
  textWrap: '[balance]',
})

const reasonClass = css({mb: '3', color: 'diffs.muted.foreground', textWrap: '[pretty]'})

const retryClass = css({mb: '6', fontWeight: 'medium'})

const actionsClass = css({display: 'flex', flexWrap: 'wrap', gap: '3'})

export function RateLimitedPage({returnTo, retryAfterSeconds}: SignInRateLimit) {
  return (
    <div className={pageClass}>
      <main className={mainClass}>
        <Link to="/" className={homeLinkClass}>
          <SiteMark />
          revision.city
        </Link>
        <h1 className={headingClass}>GitHub is rate limiting Cloudflare</h1>
        <p className={reasonClass}>
          Your sign-in didn’t finish because GitHub is limiting requests from Cloudflare, which
          revision.city runs on. Your GitHub account and permissions are fine.
        </p>
        <p className={retryClass}>{formatRetryAdvice(retryAfterSeconds)}</p>
        <div className={actionsClass}>
          <Button asChild>
            <a href={getGitHubLoginURL(returnTo)}>
              <IconBrandGithub className={css({w: '3.5', h: '3.5'})} />
              Try signing in again
            </a>
          </Button>
          <Button asChild variant="outline">
            <a href={returnTo}>Continue without signing in</a>
          </Button>
        </div>
      </main>
    </div>
  )
}
