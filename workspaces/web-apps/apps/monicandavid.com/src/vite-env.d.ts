/// <reference types="vite/client" />

interface ImportMetaEnv {
  // The deployment's own URL, set for preview builds (src/site.ts).
  readonly VITE_PUBLIC_SITE_URL?: string
}
