# @davidjfelix/og

The OpenGraph integration every app in the workspace shares: one tag builder whose output each
framework consumes directly, one site-level helper that fills in the fields a share card needs, and
the Takumi title-card renderer that draws the 1200x630 PNG behind every app's `og:image` -- at
request time on Cloudflare Workers, or at build time in Node for djf.io's prerendered per-post
cards. Consumed as a workspace dependency; apps import raw TypeScript source (no build step -- every
consumer bundles with Vite or Nitro).

| Subpath           | Contents                                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `.`               | `ogTags` -- OpenGraph/Twitter meta tags as plain attribute objects; `ogSite`; `ogImageSize`                                           |
| `./image`         | `createOgRenderer` -- the title card as PNG bytes, given a runtime; `ogCardNode` -- the card's Takumi node tree; `OgTheme`            |
| `./card`          | `ogCard` -- the `/og/default.png` request handler with edge caching; `ogCards` -- the same for a family of cards resolved per request |
| `./version`       | `readDeployedVersion` -- the id of the Worker version that serves a request, for the `version` of `ogCard` and `ogCards`              |
| `./glyphs`        | `canDrawText` -- whether the card font draws each character of a text                                                                 |
| `./runtime/vite`  | The runtime for Vite-bundled Workers (TanStack Start, Astro, SvelteKit)                                                               |
| `./runtime/nitro` | The runtime for Nitro-bundled Workers (Nuxt)                                                                                          |
| `./runtime/node`  | The runtime for Node: build-time prerendering and tests                                                                               |
| `./png`           | `pngSize` -- reads a PNG's dimensions from its header, for tests                                                                      |

## Tags

`ogTags` emits only the fields it is given, so a site-level call carries the defaults and a
page-level call overrides just its own fields wherever the framework merges heads. `ogSite` builds
the site-level bundle: `og:url` and `og:image` resolved on the site's origin (scrapers only follow
absolute URLs), the shared card size and alt text, `og:locale`, and the large-image twitter card.

```ts
const site = {origin: 'https://startchi.com', siteName: 'startchi.com', title, description}
ogTags(ogSite({...site, path: pathname}))
```

Every entry is `{property, content}` or `{name, content}`, which all four frameworks take as-is.

Astro -- spread onto `<meta>` in a layout's head:

```astro
{ogTags(ogSite({...site, path: Astro.url.pathname})).map((tag) => (
  <meta {...tag} />
))}
```

TanStack Start -- the shapes are members of `MetaDescriptor`, head merging dedupes by name/property
with the leaf-most route winning, and the root route reads the requested path off the leaf match:

```ts
head: ({matches}) => ({meta: ogTags(ogSite({...site, path: matches.at(-1)?.pathname ?? '/'}))})
```

SvelteKit -- render inside `svelte:head`:

```svelte
{#each ogTags(ogSite({...site, path: page.url.pathname})) as tag}
  <meta {...tag} />
{/each}
```

Nuxt -- pass to unhead:

```ts
useHead({title, meta: ogTags(ogSite({...site, path: useRoute().path}))})
```

A page spreads over the helper to override or drop fields: ravrun's prerendered SPA shell serves
every path, so it passes `url: undefined`; an app without a card passes `image: undefined` and
`twitter: {card: 'summary'}`.

The origin is a build-time value. A preview build receives its own `pr-<N>` URL from
`.depot/actions/preview-wrangler` under the framework's public env prefix (`PUBLIC_SITE_URL`,
`VITE_PUBLIC_SITE_URL`, `NUXT_PUBLIC_SITE_URL`) and each app's `site.origin` prefers it, so a
preview's tags name the preview; production builds carry the canonical origin.

## The card

`createOgRenderer(runtime)` returns
`render({title, description, siteName, author?, date?, theme?})`, which resolves to PNG bytes:
[Takumi](https://takumi.kane.tw) lays the card out in Inter (regular and bold) and rasterizes it in
one pass, with no SVG between the two. `theme` is `{background, foreground, muted, accent?}`; each
app passes the values behind its own design tokens, and the default is djf.io's dark zinc card.
Takumi runs on WebAssembly (`@takumi-rs/wasm`, about 1.9 MB of each Worker's gzipped upload), so the
same code renders everywhere. A runtime is the way that the wasm binary and the font bytes get to
it:

- `./runtime/vite`: `.wasm` imports become WebAssembly modules uploaded with the Worker (the only
  form Workers accept -- they refuse to compile wasm from bytes at runtime) through the Cloudflare
  Vite plugin's module rule, and `?inline` folds the font files into the bundle as data URLs.
  SvelteKit's Cloudflare adapter (v10 and later) builds its worker through the same Vite plugin, so
  the module rule also applies there and monicandavid.com needs no plugin of its own. This runtime
  does not load in Node. A SvelteKit route imports it on the first request, because the build
  imports every route module in Node (monicandavid.com). An Astro app that prerenders in Node sets
  `prerender = false` on its card route (davidjfelix.com).
- `./runtime/nitro`: unwasm's `?module` suffix and Nitro's `raw:` prefix do the same for Nuxt,
  behind `nitro.experimental.wasm`.
- `./runtime/node`: reads the binary and fonts from disk, for djf.io's prerendered endpoint and the
  package's own tests.

Resolution starts inside this package, so the binary comes from its own tree and no app declares
Takumi or the font package -- except djf.io, whose Vite SSR build externalizes them for the Node
prerender, where the emitted chunk resolves from the app's tree instead.

The fonts are the latin subset of `@fontsource/inter` as WOFF2, because Takumi does not read the
older WOFF. A character outside the subset draws as Inter's missing-glyph box. `canDrawText(text)`
on `./glyphs` tells an app if a text draws, so that it can show other text.

`ogCard({runtime, ...card})` is the request handler apps mount at `/og/default.png`: it renders once
and keeps the response in the Workers Cache API's default cache (a day's `max-age`), so a burst of
scrapers unfurling one shared link rasterizes it once per edge location.
`ogCards({runtime, card, maxAge?})` is the same handler for a family of cards: `card(request)`
returns the params for the card a request names (revision.city reads the diff out of the path and
asks GitHub for the pull request's public title), or `undefined` for a 404, which is never cached.
Each URL is its own cache entry, and a card may carry its own `maxAge` when the resolver knows
better than the default (a card drawn without the data it asked for keeps a short life).

Both handlers answer HEAD as well as GET -- the same status and headers, `Content-Length` included,
and no body -- because some scrapers and CDNs probe an image before fetching it, and both key the
cache by a GET request whatever the incoming method, the only key the Workers cache accepts. Each
framework delivers HEAD to them its own way: the TanStack Start routes register `HEAD` beside `GET`,
pkg.dog mounts a `default.png.head.ts` beside the `.get.ts` (Nitro has no HEAD-to-GET fallback, and
its unenv fetch bridge drops the `Content-Length` from a HEAD response on the way out), and Astro
and SvelteKit forward a HEAD to the `GET` export themselves.

A cached card outlives the deploy that drew it, so both handlers take `version`: the deployed
version rendering the cards, or a function resolving it per request. Each version keeps its own
cache entries and a deploy starts from an empty card cache instead of serving the previous version's
cards until they expire. The apps pass `readDeployedVersion` from `./version`, which reads the id of
the version metadata binding named `CF_VERSION_METADATA` (`bindings.versionMetadata()` in
`cloudflare.config.ts`, `[version_metadata]` in `wrangler.toml`). Without the binding it gives
`undefined`, and each URL keeps one entry.

The renderer starts Takumi and registers the fonts on the first card. Cards that arrive during the
start wait on the same start. If the start fails, those cards fail, and the next card starts again.

## Tests

`vitest.config.ts` carries a small plugin that stands in for the bundlers, so the Vite and Nitro
runtime modules run under Vitest exactly as written and every runtime renders a real card in the
suite. `pngSize` on `./png` reads a card's dimensions from the PNG header, which is what each app's
e2e asserts against the size the `og:image:width/height` meta advertises.

`image.test.ts` keeps a PNG of three cards in `src/image.test.ts-snapshots/`. A card fails when more
than 1% of its pixels change, the same limit as the Playwright screenshots of the apps. Thus a
Takumi update that only moves antialiasing passes. Takumi decodes the PNGs itself, so the check
needs no image library. The PNGs update by Vitest's snapshot rules: `bun run test -u` writes them
after a change that you want, and a local run writes a missing one. In CI, a missing PNG fails the
test. The tests also measure the card layout through Takumi (`ogCardNode` is the tree that the
renderer draws). Every line stays inside the padding, a long title wraps at the smaller size, and
markup characters show as the same characters.
