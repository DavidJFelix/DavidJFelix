import {encodeFlagOverrides, FLAG_OVERRIDES_COOKIE} from '@davidjfelix/flags'
import type {BrowserContext, Page} from '@playwright/test'
import {expect, test} from '@playwright/test'

import type {FlagName} from '../flags/flags'
import type {SymbolDiff} from '../symbols/lib/code-symbol'

const DIFF_PATH = '/diffs/o/r/pull/1'

const PATCH = `diff --git a/src/widget.ts b/src/widget.ts
index 1111111..2222222 100644
--- a/src/widget.ts
+++ b/src/widget.ts
@@ -1,7 +1,7 @@
 export class Widget {
   render() {
-    return 1
+    return 2
   }
 }
-export function greet(name: string) {
+export function welcome(name: string) {
   return name
 }
`

const SYMBOL_DIFF: SymbolDiff = {
  path: 'src/widget.ts',
  language: 'typescript',
  changes: [
    {
      type: 'renamed',
      kind: 'function',
      name: 'welcome',
      qualifiedName: 'welcome',
      previousQualifiedName: 'greet',
      oldRange: {startLine: 6, endLine: 8},
      newRange: {startLine: 6, endLine: 8},
      similarity: 0.9,
    },
    {
      type: 'modified',
      kind: 'method',
      name: 'render',
      qualifiedName: 'Widget.render',
      oldRange: {startLine: 2, endLine: 4},
      newRange: {startLine: 2, endLine: 4},
    },
  ],
  summary: {added: 0, deleted: 0, modified: 1, moved: 0, renamed: 1},
}

// The tests set the flag themselves: its default is on in a preview and off in the local run.
interface SetSemanticDiffTabParams {
  baseURL: string | undefined
  context: BrowserContext
  isOn: boolean
}

async function setSemanticDiffTab({baseURL, context, isOn}: SetSemanticDiffTabParams) {
  await context.addCookies([
    {
      name: FLAG_OVERRIDES_COOKIE,
      value: encodeFlagOverrides<FlagName>({'semantic-diff-tab': isOn}),
      url: new URL('/', baseURL).href,
    },
  ])
}

interface DiffRouteStub {
  failingPullNumbers: Set<number>
  symbolDiffRequestCount: number
}

interface StubDiffRoutesOptions {
  patch?: string
  symbolDiff?: SymbolDiff
}

async function stubDiffRoutes(
  page: Page,
  {patch = PATCH, symbolDiff = SYMBOL_DIFF}: StubDiffRoutesOptions = {},
): Promise<DiffRouteStub> {
  const stub: DiffRouteStub = {failingPullNumbers: new Set(), symbolDiffRequestCount: 0}
  await page.route('**/api/auth/github/session', (route) =>
    route.fulfill({json: {authenticated: true, login: 'e2e-user'}}),
  )
  await page.route('**/api/diffs/diff?**', (route) => {
    const path = new URL(route.request().url()).searchParams.get('path') ?? ''
    const pullNumber = Number(path.split('/').at(-1))
    return stub.failingPullNumbers.has(pullNumber)
      ? route.fulfill({status: 500, body: 'GitHub did not answer.'})
      : route.fulfill({body: patch, contentType: 'text/plain'})
  })
  // The route answers a batch as newline-delimited JSON, one line for each file.
  await page.route('**/api/diffs/symbol-diff', (route) => {
    stub.symbolDiffRequestCount += 1
    const body: {files: {itemId: string; name: string}[]} = JSON.parse(
      route.request().postData() ?? '{}',
    )
    const lines = body.files.map((file) => {
      const diff =
        file.name === symbolDiff.path
          ? symbolDiff
          : {...symbolDiff, path: file.name, changes: [], summary: {...symbolDiff.summary}}
      return `${JSON.stringify({itemId: file.itemId, name: file.name, diff})}\n`
    })
    return route.fulfill({body: lines.join(''), contentType: 'application/x-ndjson'})
  })
  return stub
}

async function enterDiffUrl(page: Page, url: string): Promise<void> {
  const input = page.getByRole('textbox', {name: 'Diff URL'})
  await input.fill(url)
  await input.press('Enter')
}

async function openSemanticDiff(page: Page): Promise<void> {
  await page.getByRole('tab', {name: 'Semantic Diff'}).click()
  await expect(
    page.getByRole('tabpanel', {name: 'Semantic Diff'}).getByText('Widget.render'),
  ).toBeVisible()
}

test('with the flag off, the diff window has no tabs and reads no symbols', async ({
  baseURL,
  context,
  page,
}) => {
  await setSemanticDiffTab({baseURL, context, isOn: false})
  const stub = await stubDiffRoutes(page)

  await page.goto(DIFF_PATH)

  await expect(page.getByText('export class Widget').first()).toBeVisible()
  await expect(page.getByRole('tablist')).toHaveCount(0)
  expect(stub.symbolDiffRequestCount).toBe(0)
})

test('with the flag on, the diff window opens on the full diff and reads no symbols', async ({
  baseURL,
  context,
  page,
}) => {
  await setSemanticDiffTab({baseURL, context, isOn: true})
  const stub = await stubDiffRoutes(page)

  await page.goto(DIFF_PATH)

  await expect(page.getByRole('tablist', {name: 'Diff views'})).toBeVisible()
  await expect(page.getByRole('tab', {name: 'Full Diff'})).toHaveAttribute('aria-selected', 'true')
  await expect(
    page.getByRole('tabpanel', {name: 'Full Diff'}).getByText('export class Widget').first(),
  ).toBeVisible()
  expect(stub.symbolDiffRequestCount).toBe(0)

  await openSemanticDiff(page)
  expect(stub.symbolDiffRequestCount).toBeGreaterThan(0)
})

test('a symbol in the semantic diff opens the full diff at its code', async ({
  baseURL,
  context,
  page,
}) => {
  await setSemanticDiffTab({baseURL, context, isOn: true})
  await stubDiffRoutes(page)
  await page.goto(DIFF_PATH)

  await openSemanticDiff(page)
  const semanticPanel = page.getByRole('tabpanel', {name: 'Semantic Diff'})
  await expect(semanticPanel.getByText('welcome')).toBeVisible()
  await expect(semanticPanel.getByText('Only the name changed.')).toBeVisible()

  await semanticPanel.getByText('Widget.render').click()

  await expect(page.getByRole('tab', {name: 'Full Diff'})).toHaveAttribute('aria-selected', 'true')
  await expect(semanticPanel).toBeHidden()
  await expect(
    page.getByRole('tabpanel', {name: 'Full Diff'}).getByText('export class Widget').first(),
  ).toBeVisible()
})

test('a new diff in the same page opens on the full diff with the symbol reads off', async ({
  baseURL,
  context,
  page,
}) => {
  await setSemanticDiffTab({baseURL, context, isOn: true})
  const stub = await stubDiffRoutes(page)
  await page.goto(DIFF_PATH)
  await openSemanticDiff(page)

  await enterDiffUrl(page, 'https://github.com/o/r/pull/2')

  await expect(page).toHaveURL(/\/diffs\/o\/r\/pull\/2$/)
  await expect(page.getByRole('tab', {name: 'Full Diff'})).toHaveAttribute('aria-selected', 'true')
  await expect(
    page.getByRole('tabpanel', {name: 'Full Diff'}).getByText('export class Widget').first(),
  ).toBeVisible()
  const readsBeforeOpen = stub.symbolDiffRequestCount

  await openSemanticDiff(page)
  expect(stub.symbolDiffRequestCount).toBeGreaterThan(readsBeforeOpen)
})

test('a retry of a diff that failed opens on the full diff with the symbol reads off', async ({
  baseURL,
  context,
  page,
}) => {
  await setSemanticDiffTab({baseURL, context, isOn: true})
  const stub = await stubDiffRoutes(page)
  await page.goto(DIFF_PATH)
  await openSemanticDiff(page)
  stub.failingPullNumbers.add(2)
  await enterDiffUrl(page, 'https://github.com/o/r/pull/2')
  await expect(page.getByRole('button', {name: 'Try again'})).toBeVisible()
  const readsBeforeRetry = stub.symbolDiffRequestCount

  stub.failingPullNumbers.delete(2)
  await page.getByRole('button', {name: 'Try again'}).click()

  await expect(page.getByRole('tab', {name: 'Full Diff'})).toHaveAttribute('aria-selected', 'true')
  await expect(
    page.getByRole('tabpanel', {name: 'Full Diff'}).getByText('export class Widget').first(),
  ).toBeVisible()
  expect(stub.symbolDiffRequestCount).toBe(readsBeforeRetry)
})

const PAGE_PATCH = `diff --git a/src/session.ts b/src/session.ts
index 1111111..2222222 100644
--- a/src/session.ts
+++ b/src/session.ts
@@ -1,12 +1,9 @@
-export function openSession(token: string) {
+export function openSession(token: string, scope: string) {
   return token
 }
 export function closeSession(id: string) {
-  return id
+  return id.trim()
 }
-export function legacyLogin() {
-  return 0
-}
-function readCookie() {
+function readSessionCookie() {
   return document.cookie
 }
diff --git a/src/session.test.ts b/src/session.test.ts
index 1111111..2222222 100644
--- a/src/session.test.ts
+++ b/src/session.test.ts
@@ -1,1 +1,2 @@
 test('opens a session')
+test('closes a session')
diff --git a/README.md b/README.md
index 1111111..2222222 100644
--- a/README.md
+++ b/README.md
@@ -1,1 +1,1 @@
-Sessions open.
+Sessions open and close.
`

const PAGE_SYMBOL_DIFF: SymbolDiff = {
  path: 'src/session.ts',
  language: 'typescript',
  changes: [
    {
      type: 'modified',
      kind: 'function',
      name: 'openSession',
      qualifiedName: 'openSession',
      isExported: true,
      oldDeclaration: 'function openSession(token: string)',
      newDeclaration: 'function openSession(token: string, scope: string)',
      oldRange: {startLine: 1, endLine: 3},
      newRange: {startLine: 1, endLine: 3},
    },
    {
      type: 'modified',
      kind: 'function',
      name: 'closeSession',
      qualifiedName: 'closeSession',
      isExported: true,
      oldDeclaration: 'function closeSession(id: string)',
      newDeclaration: 'function closeSession(id: string)',
      oldRange: {startLine: 4, endLine: 6},
      newRange: {startLine: 4, endLine: 6},
    },
    {
      type: 'deleted',
      kind: 'function',
      name: 'legacyLogin',
      qualifiedName: 'legacyLogin',
      isExported: true,
      oldDeclaration: 'function legacyLogin()',
      oldRange: {startLine: 7, endLine: 9},
    },
    {
      type: 'renamed',
      kind: 'function',
      name: 'readSessionCookie',
      qualifiedName: 'readSessionCookie',
      previousQualifiedName: 'readCookie',
      isExported: false,
      oldRange: {startLine: 10, endLine: 12},
      newRange: {startLine: 7, endLine: 9},
      similarity: 1,
    },
  ],
  summary: {added: 0, deleted: 1, modified: 2, moved: 0, renamed: 1},
}

test('the semantic diff page sorts the changes into parts and opens a row in the full diff', async ({
  baseURL,
  context,
  page,
}) => {
  await setSemanticDiffTab({baseURL, context, isOn: true})
  await stubDiffRoutes(page, {patch: PAGE_PATCH, symbolDiff: PAGE_SYMBOL_DIFF})
  await page.goto(DIFF_PATH)
  await page.getByRole('tab', {name: 'Semantic Diff'}).click()
  const semanticPanel = page.getByRole('tabpanel', {name: 'Semantic Diff'})
  const publicSurface = semanticPanel.getByRole('region', {name: 'Public surface'})
  await expect(publicSurface).toBeVisible()

  await expect(semanticPanel.getByRole('heading', {level: 3})).toHaveText([
    'Public surface',
    'Moves and renames',
    'Tests, docs and config',
  ])
  await expect(
    semanticPanel.getByText('This diff changes 3 files. It has 3 changes to the public surface'),
  ).toBeVisible()
  await expect(
    publicSurface
      .getByRole('list', {name: /^Breaking/})
      .getByRole('button')
      .first(),
  ).toHaveAccessibleName('legacyLogin fn src/session.ts')
  await expect(
    publicSurface
      .getByRole('list', {name: /^Unknown/})
      .getByRole('button')
      .first(),
  ).toHaveAccessibleName('openSession fn src/session.ts')
  await expect(
    publicSurface
      .getByRole('list', {name: /^Compatible/})
      .getByRole('button')
      .first(),
  ).toHaveAccessibleName('closeSession fn src/session.ts')
  await expect(
    semanticPanel
      .getByRole('region', {name: 'Moves and renames'})
      .getByRole('button', {name: /readSessionCookie/}),
  ).toBeVisible()
  const testsDocsAndConfig = semanticPanel.getByRole('region', {name: 'Tests, docs and config'})
  await expect(
    testsDocsAndConfig.getByRole('button', {name: /^src\/session\.test\.ts/}),
  ).toBeVisible()
  await expect(testsDocsAndConfig.getByRole('button', {name: /^README\.md/})).toBeVisible()
  const changedRow = publicSurface
    .getByRole('listitem')
    .filter({has: page.getByRole('button', {name: /^openSession/})})
  await expect(
    changedRow.getByText('function openSession(token: string)', {exact: true}),
  ).toBeVisible()
  await expect(
    changedRow.getByText('function openSession(token: string, scope: string)', {exact: true}),
  ).toBeVisible()

  await publicSurface.getByRole('button', {name: /^closeSession/}).click()

  await expect(page.getByRole('tab', {name: 'Full Diff'})).toHaveAttribute('aria-selected', 'true')
  await expect(
    page.getByRole('tabpanel', {name: 'Full Diff'}).getByText('return id.trim()'),
  ).toBeInViewport()
})

test('the semantic diff shows the diff of an unknown change and opens other diffs by hand', async ({
  baseURL,
  context,
  page,
}) => {
  await setSemanticDiffTab({baseURL, context, isOn: true})
  await stubDiffRoutes(page, {patch: PAGE_PATCH, symbolDiff: PAGE_SYMBOL_DIFF})
  await page.goto(DIFF_PATH)
  await page.getByRole('tab', {name: 'Semantic Diff'}).click()
  const publicSurface = page
    .getByRole('tabpanel', {name: 'Semantic Diff'})
    .getByRole('region', {name: 'Public surface'})
  const unknownRow = publicSurface
    .getByRole('listitem')
    .filter({has: page.getByRole('button', {name: /^openSession/})})
  const compatibleRow = publicSurface
    .getByRole('listitem')
    .filter({has: page.getByRole('button', {name: /^closeSession/})})

  await expect(unknownRow.getByRole('button', {name: /^Hide the diff/})).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  await expect(unknownRow.locator('diffs-container')).toContainText(
    'openSession(token: string, scope: string)',
  )
  await expect(compatibleRow.locator('diffs-container')).toHaveCount(0)

  await compatibleRow.getByRole('button', {name: /^Show the diff/}).click()
  await expect(compatibleRow.locator('diffs-container')).toContainText('return id.trim()')

  await compatibleRow.getByRole('button', {name: /^Hide the diff/}).click()
  await expect(compatibleRow.getByRole('button', {name: /^Show the diff/})).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  await expect(compatibleRow.locator('diffs-container')).toBeHidden()
})

// Each file changes one line in the middle of a longer file, as in last-file-scroll.e2e.test.ts,
// so a signed-in viewer shows a "more unchanged context" row below each file.
const FILE_COUNT = 30
const MANY_FILES_PATCH = Array.from({length: FILE_COUNT}, (_, index) =>
  [
    `diff --git a/src/file-${index}.ts b/src/file-${index}.ts`,
    'index 1111111..2222222 100644',
    `--- a/src/file-${index}.ts`,
    `+++ b/src/file-${index}.ts`,
    '@@ -10,3 +10,3 @@',
    ` export const before${index} = 1`,
    `-export const changed${index} = 2`,
    `+export const changed${index} = 3`,
    ` export const after${index} = 4`,
  ].join('\n'),
).join('\n')

// One modified constant in each file, on the changed line of MANY_FILES_PATCH.
async function stubManyFileSymbolDiffs(page: Page): Promise<void> {
  await page.route('**/api/diffs/symbol-diff', (route) => {
    const body: {files: {itemId: string; name: string}[]} = JSON.parse(
      route.request().postData() ?? '{}',
    )
    const lines = body.files.map((file) => {
      const index = file.name.replace(/\D/g, '')
      const change = {
        type: 'modified',
        kind: 'constant',
        name: `changed${index}`,
        qualifiedName: `changed${index}`,
        oldRange: {startLine: 11, endLine: 11},
        newRange: {startLine: 11, endLine: 11},
      }
      const diff = {
        path: file.name,
        language: 'typescript',
        changes: [change],
        summary: {added: 0, deleted: 0, modified: 1, moved: 0, renamed: 0},
      }
      return `${JSON.stringify({itemId: file.itemId, name: file.name, diff})}\n`
    })
    return route.fulfill({body: lines.join(''), contentType: 'application/x-ndjson'})
  })
}

test('the full diff keeps its scroll position while the semantic diff is open', async ({
  baseURL,
  context,
  page,
}) => {
  await setSemanticDiffTab({baseURL, context, isOn: true})
  await stubDiffRoutes(page, {patch: MANY_FILES_PATCH})
  await stubManyFileSymbolDiffs(page)
  await page.goto(DIFF_PATH)
  const fullPanel = page.getByRole('tabpanel', {name: 'Full Diff'})
  const scroller = fullPanel.locator('.cv-scrollbar')
  await expect(fullPanel.locator('diffs-container').first()).toBeVisible()

  await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight / 2
  })
  const middleFile = fullPanel.locator('diffs-container', {hasText: 'changed15'})
  await expect(middleFile).toBeVisible()
  const scrollTop = await scroller.evaluate((element) => element.scrollTop)
  expect(scrollTop).toBeGreaterThan(0)

  await page.getByRole('tab', {name: 'Semantic Diff'}).click()
  await expect(
    page.getByRole('tabpanel', {name: 'Semantic Diff'}).getByText('changed29'),
  ).toBeVisible()
  await expect(fullPanel).toBeHidden()
  await page.getByRole('tab', {name: 'Full Diff'}).click()

  await expect(middleFile).toBeVisible()
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(scrollTop)

  const lastFile = fullPanel.locator('diffs-container', {hasText: `changed${FILE_COUNT - 1}`})
  // The viewer renders the files near the bottom only after the scroll. Each
  // render can change the scroll height, so scroll again until it stops changing.
  await expect(async () => {
    await scroller.evaluate((element) => {
      element.scrollTop = element.scrollHeight
    })
    await expect(lastFile).toBeVisible()
    const scrollerBox = await scroller.boundingBox()
    const lastFileBox = await lastFile.boundingBox()
    expect(scrollerBox).not.toBeNull()
    expect(lastFileBox).not.toBeNull()
    if (scrollerBox === null || lastFileBox === null) {
      return
    }
    expect(lastFileBox.y + lastFileBox.height).toBeLessThanOrEqual(
      scrollerBox.y + scrollerBox.height + 1,
    )
  }).toPass()
})

test('a symbol in the semantic diff scrolls the hidden full diff to its file', async ({
  baseURL,
  context,
  page,
}) => {
  await setSemanticDiffTab({baseURL, context, isOn: true})
  await stubDiffRoutes(page, {patch: MANY_FILES_PATCH})
  await stubManyFileSymbolDiffs(page)
  await page.goto(DIFF_PATH)
  const fullPanel = page.getByRole('tabpanel', {name: 'Full Diff'})
  await expect(fullPanel.locator('diffs-container').first()).toBeVisible()

  await page.getByRole('tab', {name: 'Semantic Diff'}).click()
  await page.getByRole('tabpanel', {name: 'Semantic Diff'}).getByText('changed25').click()

  await expect(page.getByRole('tab', {name: 'Full Diff'})).toHaveAttribute('aria-selected', 'true')
  await expect(fullPanel.getByText('export const changed25 = 3')).toBeInViewport()
})
