import {expect, test} from '@playwright/test'
import {getSignInRateLimitedURL} from './lib/rate-limit'

const RETURN_TO = '/inbox'
const PAGE = getSignInRateLimitedURL({returnTo: RETURN_TO, retryAfterSeconds: 300})

test('the sign-in rate limit page answers 503 with Retry-After, also on a reload', async ({
  page,
}) => {
  const first = await page.goto(PAGE)
  expect(first?.status()).toBe(503)
  expect(first?.headers()['retry-after']).toBe('300')

  const reloaded = await page.reload()
  expect(reloaded?.status()).toBe(503)
  await expect(
    page.getByRole('heading', {level: 1, name: 'GitHub is rate limiting Cloudflare'}),
  ).toBeVisible()
  await expect(page.getByText('Try again in about 5 minutes.')).toBeVisible()
})

test('the sign-in rate limit page starts a new sign-in or goes back without one', async ({
  page,
}) => {
  await page.goto(PAGE)
  await expect(page.getByRole('link', {name: 'Try signing in again'})).toHaveAttribute(
    'href',
    `/api/auth/github/login?${new URLSearchParams({returnTo: RETURN_TO})}`,
  )

  await page.getByRole('link', {name: 'Continue without signing in'}).click()

  await expect(page).toHaveURL(RETURN_TO)
})

test('the sign-in rate limit page ignores values that are not from this site', async ({page}) => {
  await page.goto('/sign-in-rate-limited?returnTo=//evil.test/x&retryAfterSeconds=soon')

  await expect(page.getByText('Try again in a few minutes.')).toBeVisible()
  await expect(page.getByRole('link', {name: 'Continue without signing in'})).toHaveAttribute(
    'href',
    '/diffs',
  )
})
