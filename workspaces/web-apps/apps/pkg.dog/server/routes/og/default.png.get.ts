import {ogCard} from '@davidjfelix/og/card'
import {nitroRuntime} from '@davidjfelix/og/runtime/nitro'
import {readDeployedVersion} from '@davidjfelix/og/version'
import {defineEventHandler, toWebRequest} from 'h3'
import {cardTheme, site} from '../../../shared/site'

const card = ogCard({
  runtime: nitroRuntime,
  version: readDeployedVersion,
  title: site.title,
  description: site.description,
  siteName: site.siteName,
  theme: cardTheme,
})

export default defineEventHandler((event) => card(toWebRequest(event)))
