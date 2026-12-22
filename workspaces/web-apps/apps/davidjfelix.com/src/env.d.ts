/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

interface ImportMetaEnv {
  // The deployment's own URL, set for preview builds (src/site.ts).
  readonly PUBLIC_SITE_URL?: string
}
