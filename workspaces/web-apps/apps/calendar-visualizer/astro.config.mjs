// oxlint's import/default can't follow these adapters' default exports through
// their conditional exports; the default import is the documented entry and
// resolves at build.
// eslint-disable-next-line import/default
import cloudflare from '@astrojs/cloudflare'
import react from '@astrojs/react'
import {observability} from '@davidjfelix/observability-astro'
import {defineConfig, sessionDrivers} from 'astro/config'

// The Cloudflare adapter exists only so the on-demand endpoints -- the PostHog
// and Sentry relays that the observability integration adds at /diag and /bugs
// -- can run on demand; every page stays prerendered and is served straight
// from assets, so the worker is invoked only for those routes.
//
// `prerenderEnvironment: 'node'` keeps prerendering in Node rather than the
// adapter's default workerd, so the React island's build-time render (which
// pulls in date-holidays/date-fns) runs in a full Node environment.
// `imageService: 'passthrough'` skips the adapter's default Cloudflare Images
// integration (this app ships no astro:assets images), keeping the worker free
// of the IMAGES binding.
//
// Skipped under Vitest: vitest.config.ts builds on getViteConfig, which would
// otherwise load the Cloudflare Vite plugin and reject Vitest's SSR config. Unit
// tests cover only the calendar-state logic, so they need no adapter.
const adapter = process.env.VITEST
  ? undefined
  : cloudflare({imageService: 'passthrough', prerenderEnvironment: 'node'})

// https://astro.build/config
export default defineConfig({
  adapter,
  // The site has no sessions. Without this the Cloudflare adapter defaults to a
  // KV-backed session driver, which would require provisioning a SESSION KV
  // namespace; the no-op driver keeps the worker binding-free.
  session: {driver: sessionDrivers.null()},
  integrations: [observability(), react()],
})
