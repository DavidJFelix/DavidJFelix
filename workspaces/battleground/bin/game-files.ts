// Which files in dist/ go to R2 instead of the static assets, and how browsers
// may cache them. The Worker in worker/index.ts serves them from R2.

// Gitignore syntax, written to dist/.assetsignore so `wrangler deploy` skips them.
export const gameFilePatterns = ['*.wasm', 'assets/'] as const

export const isGameFile = (path: string): boolean =>
  path.endsWith('.wasm') || path.startsWith('assets/')

// trunk puts a content hash in the wasm file name, so a new build gets a new URL.
const hashedWasm = /-[0-9a-f]{16}_bg\.wasm$/

export const cacheControl = (path: string): string =>
  hashedWasm.test(path) ? 'public, max-age=31536000, immutable' : 'public, max-age=300'
