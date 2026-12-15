import type {Page} from '@playwright/test'
import {expect, test} from '@playwright/test'

const PATCH = `diff --git a/src/widget.ts b/src/widget.ts
index 1111111..2222222 100644
--- a/src/widget.ts
+++ b/src/widget.ts
@@ -1,3 +1,3 @@
 export function render() {
-  return 1
+  return 2
 }
`

interface DiffRouteStub {
  failingPullNumbers: Set<number>
}

async function stubDiffRoutes(page: Page): Promise<DiffRouteStub> {
  const stub: DiffRouteStub = {failingPullNumbers: new Set()}
  await page.route('**/api/auth/github/session', (route) =>
    route.fulfill({json: {authenticated: true, login: 'e2e-user'}}),
  )
  await page.route('**/api/diffs/diff?**', (route) => {
    const path = new URL(route.request().url()).searchParams.get('path') ?? ''
    const pullNumber = Number(path.split('/').at(-1))
    return stub.failingPullNumbers.has(pullNumber)
      ? route.fulfill({status: 500, body: 'GitHub did not answer.'})
      : route.fulfill({body: PATCH, contentType: 'text/plain'})
  })
  await page.route('**/api/diffs/symbol-diff', (route) =>
    route.fulfill({body: '', contentType: 'application/x-ndjson'}),
  )
  return stub
}

async function openSymbolsTab(page: Page): Promise<void> {
  await page.goto('/diffs/o/r/pull/1')
  await page.getByRole('button', {name: 'Symbols'}).click()
  await expect(page.getByRole('region', {name: 'Symbols'})).toBeVisible()
}

async function enterDiffUrl(page: Page, url: string): Promise<void> {
  const input = page.getByRole('textbox', {name: 'Diff URL'})
  await input.fill(url)
  await input.press('Enter')
}

test('a new diff in the same page opens the sidebar on the files tab', async ({page}) => {
  await stubDiffRoutes(page)
  await openSymbolsTab(page)

  await enterDiffUrl(page, 'https://github.com/o/r/pull/2')

  await expect(page).toHaveURL(/\/diffs\/o\/r\/pull\/2$/)
  await expect(page.getByRole('region', {name: 'Files'})).toBeVisible()
  await expect(page.getByRole('region', {name: 'Symbols'})).toBeHidden()
})

test('a retry of a diff that failed opens the sidebar on the files tab', async ({page}) => {
  const stub = await stubDiffRoutes(page)
  await openSymbolsTab(page)
  stub.failingPullNumbers.add(2)
  await enterDiffUrl(page, 'https://github.com/o/r/pull/2')
  await expect(page.getByRole('button', {name: 'Try again'})).toBeVisible()

  stub.failingPullNumbers.delete(2)
  await page.getByRole('button', {name: 'Try again'}).click()

  await expect(page.getByRole('region', {name: 'Files'})).toBeVisible()
  await expect(page.getByRole('region', {name: 'Symbols'})).toBeHidden()
})
