// Vite inlines these values at build, in the app that imports the package.
interface ImportMetaEnv {
  readonly MODE: string
  readonly SSR: boolean
  readonly VITE_PUBLIC_SENTRY_DSN?: string
  readonly VITE_PUBLIC_POSTHOG_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
