/// <reference types="vite/client" />

// Client-exposed observability config. Optional: each integration stays off until
// its value is provided at build, so the app runs uninstrumented in dev and in
// any deploy where the vars aren't set. The worker-side Sentry in src/server.ts
// reads the same VITE_PUBLIC_SENTRY_DSN, inlined at build.
interface ImportMetaEnv {
  readonly VITE_PUBLIC_SENTRY_DSN?: string
  readonly VITE_PUBLIC_POSTHOG_KEY?: string
  // The deployment's own URL, set for preview builds (src/site.ts).
  readonly VITE_PUBLIC_SITE_URL?: string
  // 'dev' when the build is for the dev worker, from the vite mode (vite.config.ts).
  readonly VITE_PUBLIC_DEPLOY_ENV?: string
}

// Optional while cloudflare.config.ts does not bind them.
declare namespace Cloudflare {
  interface Env {
    LOGIN_EGRESS?: Fetcher
    GATEWAY_EGRESS?: Fetcher
  }
}
