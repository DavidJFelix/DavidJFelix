import {IconBrandGithub} from '@pierre/icons'

import {css} from 'styled-system/css'

import {SiteMark} from '@/components/site-mark'
import {
  type GitHubSession,
  getGitHubLoginURL,
  getGitHubLogoutEverywhereURL,
  useGitHubSession,
} from '@/diffs/components/hooks/use-github-session'
import {Button} from '@/diffs/components/ui/button'

const SETTINGS_PATH = '/settings'

const pageClass = css({display: 'flex', minH: 'svh', flexDirection: 'column', alignItems: 'center'})

const mainClass = css({w: '2xl', maxW: 'screen', px: '6', py: '8'})

const headingClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1.5',
  mb: '6',
  fontSize: '2xl',
  lineHeight: '[2rem]',
  fontWeight: 'semibold',
  letterSpacing: 'tight',
})

const sectionHeadingClass = css({mb: '2', fontSize: 'sm', fontWeight: 'semibold'})

const listClass = css({
  bg: 'diffs.background',
  rounded: 'diffs.lg',
  borderWidth: '1px',
  '& > li + li': {borderTopWidth: '1px', borderColor: 'diffs.border/70'},
})

const rowClass = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  px: '4',
  py: '3',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
})

const detailClass = css({color: 'diffs.muted.foreground', textWrap: '[pretty]'})

export function SettingsPage() {
  return <SettingsView session={useGitHubSession()} />
}

interface SettingsViewProps {
  session: GitHubSession
}

export function SettingsView({session}: SettingsViewProps) {
  return (
    <div className={pageClass}>
      <main className={mainClass}>
        <h1 className={headingClass}>
          <SiteMark />
          Settings
        </h1>
        <section aria-labelledby="settings-account">
          <h2 id="settings-account" className={sectionHeadingClass}>
            Account
          </h2>
          {session.status === 'authenticated' && <AccountRows login={session.login} />}
          {session.status === 'anonymous' && <SignInRow />}
        </section>
      </main>
    </div>
  )
}

interface AccountRowsProps {
  login?: string
}

function AccountRows({login}: AccountRowsProps) {
  return (
    <ul className={listClass}>
      <li className={rowClass}>
        <span>
          Signed in with GitHub as <strong>{login}</strong>.
        </span>
      </li>
      <li className={rowClass}>
        <p className={detailClass}>Sign out in every browser, this one included.</p>
        {/* A plain form POST: the browser follows the redirect and applies the cleared cookie. */}
        <form
          method="post"
          action={getGitHubLogoutEverywhereURL(SETTINGS_PATH)}
          aria-label="Sign out everywhere"
        >
          <Button type="submit" variant="outline" size="sm">
            Sign out everywhere
          </Button>
        </form>
      </li>
    </ul>
  )
}

function SignInRow() {
  return (
    <ul className={listClass}>
      <li className={rowClass}>
        <p className={detailClass}>Sign in to manage your account.</p>
        <Button asChild size="sm">
          <a href={getGitHubLoginURL(SETTINGS_PATH)}>
            <IconBrandGithub className={css({w: '3.5', h: '3.5', mr: '1.5'})} />
            Sign in with GitHub
          </a>
        </Button>
      </li>
    </ul>
  )
}
