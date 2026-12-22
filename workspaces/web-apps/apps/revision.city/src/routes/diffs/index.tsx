// cSpell:ignore ghostty -- example repository slug
import {IconArrow, IconArrowRightShort} from '@pierre/icons'
import {createFileRoute, Link} from '@tanstack/react-router'
import {memo} from 'react'

import {css, cx} from 'styled-system/css'

import {SiteMark} from '@/components/site-mark'
import {DiffUrlForm} from '@/diffs/components/diff-url-form'
import {GitHubAuthControl} from '@/diffs/components/github-auth-control'
import {useGitHubSession} from '@/diffs/components/hooks/use-github-session'
import {Button} from '@/diffs/components/ui/button'

export const Route = createFileRoute('/diffs/')({
  component: DiffsHomePage,
})

const diffLineBadge = css.raw({
  display: 'inline-flex',
  roundedRight: 'sm',
  py: '[0.0625rem]',
  pr: '1.5',
  pl: '1.5',
})

const deletedBadgeClass = css(diffLineBadge, {
  bg: 'diffs.deleted/15',
  color: 'diffs.deleted.strong',
  _dark: {bg: 'diffs.deleted/10', color: 'diffs.deleted'},
})

const addedBadgeClass = css(diffLineBadge, {
  bg: 'diffs.added/15',
  color: 'diffs.added.strong',
  _dark: {bg: 'diffs.added/10', color: 'diffs.added'},
})

const EXAMPLE_URLS = [
  'oven-sh/bun/pull/30412',
  'nodejs/node/pull/59805',
  'ghostty-org/ghostty/pull/12291',
] as const

const EXAMPLE_LINKS = EXAMPLE_URLS.map((url) => ({url, params: {_splat: url}}))
const LINUX_COMPARE_PARAMS = {_splat: 'torvalds/linux/compare/v6.0...v7.0'}

function DiffsHomePage() {
  return (
    <div
      className={css({
        display: 'flex',
        minH: 'svh',
        minW: 'screen',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        bg: {md: 'var(--diffs-sidebar-bg)'},
        py: {md: '12'},
      })}
    >
      <section
        className={css({
          position: 'relative',
          display: {base: 'flex', md: 'block'},
          minH: {base: 'svh', md: '0'},
          w: '2xl',
          maxW: 'screen',
          flexDirection: 'column',
          justifyContent: 'center',
          '& > * + *': {mt: '4'},
          px: '6',
          pt: '8',
          fontSize: 'sm',
          lineHeight: '[1.25rem]',
          '@media (min-width: 340px)': {fontSize: '[base]', lineHeight: '[1.5rem]'},
        })}
      >
        <h2
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: '1.5',
            fontSize: '2xl',
            lineHeight: '[2rem]',
            fontWeight: 'semibold',
            letterSpacing: 'tight',
          })}
        >
          <SiteMark />
          Diffs
        </h2>
        <p className={css({color: 'diffs.muted.foreground', textWrap: '[pretty]'})}>
          View code changes from any public GitHub diff—PRs, comparisons, commits, diffs, and
          patches—with a super-freaking-fast, beautiful, and virtualized interface by putting{' '}
          <code>revision.city/diffs/</code> in front of any <code>github.com</code> path.
        </p>
        <div
          className={css({
            color: 'diffs.muted.foreground',
            display: 'flex',
            flexDirection: 'column',
            gap: '[2px]',
            fontFamily: 'diffs.mono',
            lineHeight: '[22px]',
            letterSpacing: 'tight',
          })}
        >
          <code
            className={cx(
              'diffs-border-deleted',
              css({roundedLeft: 'sm', fontWeight: 'normal', color: 'inherit'}),
            )}
          >
            <span className={css({minW: '0', truncate: true})}>
              <code className={deletedBadgeClass}>- github</code>
              .com/org/repo/pull/number
            </span>
          </code>
          <code
            className={css({
              truncate: true,
              roundedLeft: 'sm',
              borderLeftWidth: '4px',
              borderColor: 'diffs.added',
              fontWeight: 'normal',
              color: 'inherit',
            })}
          >
            <code className={addedBadgeClass}>+ revision.city/diffs</code>
            /org/repo/pull/number
          </code>
        </div>
        <div
          className={css({
            bg: {base: 'diffs.accent', md: 'diffs.background'},
            overflow: 'hidden',
            rounded: 'diffs.lg',
            borderWidth: '1px',
            my: {md: '6'},
          })}
        >
          <HomeFetchForm />
          <HomeGitHubAuthForm />
        </div>
        <InboxLink />
        <div className={css({'& > * + *': {mt: '2'}})}>
          <h3
            className={css({
              color: 'diffs.muted.foreground',
              fontSize: 'sm',
              lineHeight: '[1.25rem]',
              fontWeight: 'normal',
            })}
          >
            Enter a URL above, or use one of these:
          </h3>
          <ul
            className={css({
              mb: '5',
              display: 'flex',
              flexDirection: 'column',
              gap: '1',
              fontSize: 'sm',
              lineHeight: '[1.25rem]',
            })}
          >
            {EXAMPLE_LINKS.map(({url, params}) => (
              <li
                key={url}
                className={css({
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'flex-start',
                  gap: '1',
                })}
              >
                <IconArrowRightShort
                  className={css({mt: '0.5', flexShrink: '0', opacity: '0.5'})}
                />
                <div>
                  <Link to="/diffs/$" params={params} className="inline-link">
                    <span className={css({display: {base: 'none', md: 'inline'}})}>
                      https://github.com/
                    </span>
                    {url}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
          <p
            className={css({
              color: 'diffs.muted.foreground',
              display: {base: 'none', md: 'block'},
              fontSize: 'sm',
              lineHeight: '[1.25rem]',
            })}
          >
            You can also compare millions of lines with ease, like{' '}
            <Link to="/diffs/$" params={LINUX_COMPARE_PARAMS} className="inline-link">
              v6...v7 of Linux
            </Link>
            . This sometimes crashes mobile browsers, and GitHub unreliably serves diffs over 100k
            lines with a delayed first byte.
          </p>
        </div>
      </section>
    </div>
  )
}

// Submitting the home form should move to the shareable viewer URL first. The
// viewer route owns fetching and renders its own loading state there.
const HomeFetchForm = memo(function HomeFetchForm() {
  return (
    <div className={css({pl: '4', pr: '2', py: '1.5'})}>
      <DiffUrlForm
        placeholder="https://github.com/org/repo/123"
        inputClassName={css({
          fontSize: 'md',
          h: '12',
          w: 'full',
          textAlign: 'start',
        })}
      >
        {(isPending, url) => (
          <Button
            type="submit"
            variant="ghost"
            size="icon-md"
            disabled={isPending || url.length === 0}
            aria-label={isPending ? 'Fetching…' : 'Fetch'}
          >
            <IconArrow className={css({w: '4', h: '4', transform: 'rotate(180deg)'})} />
          </Button>
        )}
      </DiffUrlForm>
    </div>
  )
})

const HomeGitHubAuthForm = memo(function HomeGitHubAuthForm() {
  return (
    <GitHubAuthControl
      className={css({
        borderColor: 'diffs.border/70',
        borderTopWidth: '1px',
        px: '4',
        py: '3',
      })}
      title="Private GitHub access"
    />
  )
})

const InboxLink = memo(function InboxLink() {
  const session = useGitHubSession()
  if (session.status !== 'authenticated') {
    return null
  }
  return (
    <p
      className={css({
        color: 'diffs.muted.foreground',
        display: 'flex',
        alignItems: 'flex-start',
        gap: '1',
        fontSize: 'sm',
        lineHeight: '[1.25rem]',
      })}
    >
      <IconArrowRightShort className={css({mt: '0.5', flexShrink: '0', opacity: '0.5'})} />
      <span>
        <Link to="/inbox" className="inline-link">
          Open your inbox
        </Link>{' '}
        to see your open pull requests.
      </span>
    </p>
  )
})
