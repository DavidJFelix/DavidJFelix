import {ogCard} from '@davidjfelix/og/card'
import {readDeployedVersion} from '@davidjfelix/og/version'
import {cardTheme, site} from '../../../site'
import type {RequestHandler} from './$types'

// The route loads the runtime on the first request, not at import: SvelteKit's
// build imports every route module in Node, where viteRuntime does not load.
export const GET: RequestHandler = async ({request}) => {
  const {viteRuntime} = await import('@davidjfelix/og/runtime/vite')
  const card = ogCard({
    runtime: viteRuntime,
    version: readDeployedVersion,
    title: site.title,
    description: site.description,
    siteName: site.siteName,
    theme: cardTheme,
  })
  return card(request)
}
