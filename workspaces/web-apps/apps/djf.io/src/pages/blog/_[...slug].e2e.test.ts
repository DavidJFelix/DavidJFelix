import {expect, test} from '@playwright/test'

test('a blog post page renders MDX content and frontmatter', async ({page}) => {
  await page.goto('/blog')
  await page.getByRole('link', {name: 'On Running'}).click()

  await expect(page).toHaveURL(/\/blog\/2025-12-07-on-running\/?$/)
  await expect(page.getByRole('heading', {level: 1, name: 'On Running'})).toBeVisible()
  await expect(page.getByText(/running about four to five times a week/)).toBeVisible()
  await expect(page.getByRole('heading', {level: 2, name: 'Finding your pace'})).toBeVisible()
})

test('a blog post with a hero image in frontmatter displays it', async ({page}) => {
  await page.goto('/blog/2023-12-30-shipposting')

  const hero = page.getByRole('img', {
    name: /software engineer with short blond hair/,
  })
  await expect(hero).toBeVisible()
  const naturalWidth = await hero.evaluate((img) =>
    img instanceof HTMLImageElement ? img.naturalWidth : 0,
  )
  expect(naturalWidth).toBeGreaterThan(0)
})

test('a blog post with a hero tagline in frontmatter displays it under the title', async ({
  page,
}) => {
  await page.goto('/blog/2023-12-30-shipposting')

  await expect(
    page.getByText("Resolving to ship more in 2024. It's easier said than done"),
  ).toBeVisible()
})

test('a blog post links its chronological neighbor', async ({page}) => {
  await page.goto('/blog/2025-12-07-on-running/')

  await page
    .getByRole('navigation', {name: 'More posts'})
    .getByRole('link', {name: /On Positivity/})
    .click()
  await expect(page).toHaveURL(/\/blog\/2024-04-26-on-positivity\/?$/)
})

test('a blog post omits the standard.site document link in offline builds', async ({page}) => {
  // The document <link>'s rkey is a server-assigned TID resolved from the live
  // PDS only when the deploy sets STANDARD_SITE_RESOLVE. This suite boots a plain
  // local production build without it, so the link is absent (deterministic).
  await page.goto('/blog/2025-12-07-on-running')

  await expect(page.locator('link[rel="site.standard.document"]')).toHaveCount(0)
})
