// Astro inlines these values at build, in the app that imports the package.
interface ImportMetaEnv {
  readonly PUBLIC_SENTRY_DSN?: string
  readonly PUBLIC_SENTRY_ENVIRONMENT?: string
  readonly PUBLIC_POSTHOG_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
