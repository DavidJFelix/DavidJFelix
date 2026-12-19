// Vite sets these values at build, in the app that imports the package.
interface ImportMetaEnv {
  readonly MODE: string
  readonly SSR: boolean
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
