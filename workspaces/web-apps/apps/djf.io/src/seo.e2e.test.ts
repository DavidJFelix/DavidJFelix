import {pngSize} from '@davidjfelix/og/png'
import {
  type APIRequestContext,
  type BrowserContext,
  expect,
  type Page,
  test,
} from '@playwright/test'

// A preview build bakes its own URL into absolute tags (see astro.config.mjs);
// a local production boot keeps the canonical origin.
const origin = process.env.PREVIEW_URL ? new URL(process.env.PREVIEW_URL).origin : 'https://djf.io'

const locsFrom = (xml: string): string[] =>
  [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])

const sitemapPaths = async (request: APIRequestContext): Promise<string[]> => {
  const index = await request.get('/sitemap-index.xml')
  expect(index.ok()).toBe(true)
  const sitemapLoc = locsFrom(await index.text())[0]
  const sitemap = await request.get(new URL(sitemapLoc).pathname)
  expect(sitemap.ok()).toBe(true)
  return locsFrom(await sitemap.text())
}

// Each sitemap page loads in its own tab, so the pages are checked at once.
const checkEveryPage = async (
  context: BrowserContext,
  locs: readonly string[],
  check: (page: Page, loc: string) => Promise<void>,
): Promise<void> => {
  await Promise.all(
    locs.map(async (loc) => {
      const page = await context.newPage()
      try {
        await page.goto(new URL(loc).pathname)
        await check(page, loc)
      } finally {
        await page.close()
      }
    }),
  )
}

test('robots.txt is served, points at the sitemap, and declares content signals', async ({
  request,
}) => {
  const response = await request.get('/robots.txt')
  expect(response.ok()).toBe(true)
  const body = await response.text()
  expect(body).toContain('Sitemap: https://djf.io/sitemap-index.xml')
  expect(body).toContain('Content-Signal: search=yes, ai-input=yes, ai-train=no, use=reference')
})

test('sitemap aliases serve the sitemap index content', async ({request}) => {
  const index = await request.get('/sitemap-index.xml')
  const indexBody = await index.text()
  await Promise.all(
    ['/sitemap.xml', '/sitemap_index.xml'].map(async (alias) => {
      const response = await request.get(alias)
      expect(response.ok(), `${alias} served`).toBe(true)
      expect(response.headers()['content-type'], `${alias} content type`).toContain('xml')
      expect(await response.text(), `${alias} body`).toBe(indexBody)
    }),
  )
})

test('sitemap lists the home page and every blog post', async ({request}) => {
  const locs = await sitemapPaths(request)
  expect(locs).toContain(`${origin}/`)
  expect(locs).toContain(`${origin}/blog/`)
  expect(locs).toContain(`${origin}/blog/2025-12-07-on-running/`)
})

test('every sitemap page has a title, meta description, and self-referencing canonical', async ({
  context,
  request,
}) => {
  await checkEveryPage(context, await sitemapPaths(request), async (page, loc) => {
    expect(await page.title(), `${loc} title`).toMatch(/\S/)
    const description = page.locator('head meta[name="description"]')
    await expect(description, `${loc} description`).toHaveAttribute('content', /\S/)
    const canonical = page.locator('head link[rel="canonical"]')
    await expect(canonical, `${loc} canonical`).toHaveAttribute('href', loc)
  })
})

test('every sitemap page has Open Graph and Twitter card meta with a served og image', async ({
  context,
  request,
}) => {
  const imagePaths = new Set<string>()
  await checkEveryPage(context, await sitemapPaths(request), async (page, loc) => {
    const head = page.locator('head')
    await expect(head.locator('meta[property="og:title"]'), `${loc} og:title`).toHaveAttribute(
      'content',
      /\S/,
    )
    await expect(
      head.locator('meta[property="og:description"]'),
      `${loc} og:description`,
    ).toHaveAttribute('content', /\S/)
    await expect(head.locator('meta[property="og:type"]'), `${loc} og:type`).toHaveAttribute(
      'content',
      /^(website|article)$/,
    )
    await expect(head.locator('meta[property="og:url"]'), `${loc} og:url`).toHaveAttribute(
      'content',
      loc,
    )
    await expect(head.locator('meta[property="og:locale"]'), `${loc} og:locale`).toHaveAttribute(
      'content',
      'en_US',
    )
    await expect(
      head.locator('meta[property="og:image:alt"]'),
      `${loc} og:image:alt`,
    ).toHaveAttribute('content', /\S/)
    await expect(head.locator('meta[name="twitter:card"]'), `${loc} twitter:card`).toHaveAttribute(
      'content',
      'summary_large_image',
    )
    const ogImage = await head.locator('meta[property="og:image"]').getAttribute('content')
    const ogImageUrl = new URL(ogImage ?? '')
    expect(ogImageUrl.origin, `${loc} og:image origin`).toBe(origin)
    expect(ogImageUrl.pathname, `${loc} og:image path`).toMatch(/^\/og\/.+\.png$/)
    imagePaths.add(ogImageUrl.pathname)
  })
  await Promise.all([...imagePaths].map((imagePath) => expectServedCard(request, imagePath)))
})

// The size and HEAD answer of one og card that a page names.
const expectServedCard = async (request: APIRequestContext, imagePath: string): Promise<void> => {
  const response = await request.get(imagePath)
  expect(response.ok(), `${imagePath} served`).toBe(true)
  expect(response.headers()['content-type'], `${imagePath} content type`).toContain('image/png')
  // The size the og:image:width/height meta advertises, read from the PNG
  // header without an image library.
  expect(pngSize(await response.body()), `${imagePath} size`).toEqual({width: 1200, height: 630})
  // Scrapers and CDNs probe the image with HEAD before fetching it. The
  // cards are static assets here, and Workers Assets answers a HEAD without
  // a Content-Length (locally and in production alike), so the status, the
  // type, and the empty body are what is checked.
  const probe = await request.head(imagePath)
  expect(probe.status(), `${imagePath} HEAD status`).toBe(200)
  expect(probe.headers()['content-type'], `${imagePath} HEAD content type`).toContain('image/png')
  expect((await probe.body()).byteLength, `${imagePath} HEAD body`).toBe(0)
}

// The default card and one fixed post: a new post adds a card without adding
// a baseline.
;[
  {path: '/og/default.png', snapshot: 'og-default.png'},
  {path: '/og/blog/2025-12-07-on-running.png', snapshot: 'og-on-running.png'},
].forEach(({path, snapshot}) => {
  test(`${path} matches its baseline`, async ({request}) => {
    const response = await request.get(path)
    expect(response.ok()).toBe(true)
    expect(await response.body()).toMatchSnapshot(snapshot, {maxDiffPixelRatio: 0.01})
  })
})

test('home page advertises the RSS feed', async ({page}) => {
  await page.goto('/')
  const alternate = page.locator('head link[rel="alternate"][type="application/rss+xml"]')
  await expect(alternate).toHaveAttribute('href', '/rss.xml')
})

test('blog posts embed BlogPosting and BreadcrumbList JSON-LD matching the page', async ({
  page,
}) => {
  await page.goto('/blog/2025-12-07-on-running/')
  const scripts = page.locator('script[type="application/ld+json"]')
  const jsonLd = JSON.parse((await scripts.first().textContent()) ?? '')
  expect(jsonLd['@type']).toBe('BlogPosting')
  expect(jsonLd.headline).toBe((await page.locator('h1').textContent())?.trim())
  expect(jsonLd.url).toBe(`${origin}/blog/2025-12-07-on-running/`)
  expect(jsonLd.image).toBe(`${origin}/og/blog/2025-12-07-on-running.png`)
  expect(jsonLd.datePublished).toBe('2025-12-07T00:00:00.000Z')

  await expect(page.locator('head meta[property="og:image:alt"]')).toHaveAttribute(
    'content',
    'Title card for On Running on djf.io',
  )

  const breadcrumb = JSON.parse((await scripts.nth(1).textContent()) ?? '')
  expect(breadcrumb['@type']).toBe('BreadcrumbList')
  expect(breadcrumb.itemListElement.map((item: {item: string}) => item.item)).toEqual([
    `${origin}/`,
    `${origin}/blog/`,
    `${origin}/blog/2025-12-07-on-running/`,
  ])
})
