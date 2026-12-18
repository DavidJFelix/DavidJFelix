import {IconBrandGithub} from '@pierre/icons'
import {memo} from 'react'

import {css, cx} from 'styled-system/css'
import {
  GITHUB_MANAGE_ACCESS_ENDPOINT,
  getCurrentReturnPath,
  getGitHubDisconnectURL,
  getGitHubLoginURL,
  getGitHubLogoutURL,
  useGitHubSession,
} from '@/diffs/components/hooks/use-github-session'
import {Button} from '@/diffs/components/ui/button'

interface GitHubAuthControlProps {
  className?: string
  title?: string
}

// Sign-in state for the GitHub App session. Signing in or out navigates the
// whole page through the auth routes, so the diff reloads with the new
// session applied.
export const GitHubAuthControl = memo(function GitHubAuthControl({
  className,
  title = 'GitHub Account',
}: GitHubAuthControlProps) {
  const session = useGitHubSession()
  const authenticated = session.status === 'authenticated'

  return (
    <section className={cx(css({px: '2', py: '1.5'}), className)} aria-label={title}>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '1.5',
          fontSize: 'sm',
          lineHeight: '[1.25rem]',
          fontWeight: 'medium',
        })}
      >
        <IconBrandGithub className={css({w: '4', h: '4'})} />
        <span className={css({minW: '0', flex: '1'})}>{title}</span>
        <span
          className={cx(
            css({
              rounded: 'full',
              borderWidth: '1px',
              px: '1.5',
              py: '0.5',
              fontSize: '[10px]',
              lineHeight: 'none',
              letterSpacing: 'wide',
              textTransform: 'uppercase',
            }),
            authenticated
              ? css({
                  borderColor: 'green.600',
                  bg: 'green.500',
                  color: 'white',
                  _dark: {
                    borderColor: 'green.500',
                    bg: 'green.400',
                    color: 'black',
                  },
                })
              : css({
                  color: 'diffs.muted.foreground',
                  borderColor: '[color-mix(in oklab, currentcolor 20%, transparent)]',
                }),
          )}
        >
          {authenticated ? 'Signed in' : 'Optional'}
        </span>
      </div>
      {authenticated ? (
        <>
          <p
            className={css({
              color: 'diffs.muted.foreground',
              mt: '1',
              maxW: '[31rem]',
              fontSize: '[13px]',
              textWrap: '[pretty]',
            })}
          >
            Signed in as <strong>{session.login}</strong>. Private diffs and file expansion use your
            GitHub access, one repository at a time — grant the ones you review.
          </p>
          <div
            className={css({
              mt: '2',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '2',
            })}
          >
            {/* A new tab keeps the diff behind this panel loaded and in place. */}
            <Button asChild variant="outline" size="sm">
              <a href={GITHUB_MANAGE_ACCESS_ENDPOINT} target="_blank" rel="noreferrer">
                Manage repository access
              </a>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={submitLogout}>
              Sign out
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={submitDisconnect}>
              Disconnect GitHub
            </Button>
          </div>
        </>
      ) : (
        <>
          <p
            className={css({
              color: 'diffs.muted.foreground',
              mt: '1',
              maxW: '[31rem]',
              fontSize: '[13px]',
              textWrap: '[pretty]',
            })}
          >
            Sign in with GitHub to view private diffs, expand collapsed context, and raise rate
            limits. The server keeps your GitHub access encrypted.
          </p>
          <div className={css({mt: '2', display: 'flex', alignItems: 'center', gap: '2'})}>
            <Button
              type="button"
              size="sm"
              disabled={session.status === 'loading'}
              onClick={navigateToLogin}
            >
              <IconBrandGithub className={css({w: '3.5', h: '3.5', mr: '1.5'})} />
              Sign in with GitHub
            </Button>
          </div>
        </>
      )}
    </section>
  )
})

function navigateToLogin(): void {
  window.location.assign(getGitHubLoginURL(getCurrentReturnPath()))
}

function submitLogout(): void {
  submitPost(getGitHubLogoutURL(getCurrentReturnPath()))
}

function submitDisconnect(): void {
  submitPost(getGitHubDisconnectURL(getCurrentReturnPath()))
}

// Sign-out and disconnect are POSTs, so they go as a form submission, and the
// browser follows the redirect and applies the cleared cookie as it does for a
// link.
function submitPost(action: string): void {
  const form = document.createElement('form')
  form.method = 'post'
  form.action = action
  document.body.appendChild(form)
  form.submit()
}
