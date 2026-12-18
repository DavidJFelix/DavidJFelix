// Vite inlines this value at build, in the app that imports the package.
interface ImportMetaEnv {
  readonly VITE_PUBLIC_SENTRY_DSN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
