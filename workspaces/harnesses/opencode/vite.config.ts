import {cloudflare} from '@cloudflare/vite-plugin'
import {defineConfig} from 'vite'

const shim = new URL('src/effect-platform-node-shim.ts', import.meta.url).pathname

export default defineConfig({
  // Only the index of the package goes to the shim. Its subpath modules stay.
  resolve: {alias: [{find: /^@effect\/platform-node$/, replacement: shim}]},
  // Each local run starts with an empty Durable Object database.
  plugins: [cloudflare({persistState: false})],
})
