import {startBrowserObservability} from '@davidjfelix/observability-nuxt/browser'
import {defineNuxtPlugin} from '#imports'

export default defineNuxtPlugin((nuxtApp) => {
  startBrowserObservability(nuxtApp)
})
