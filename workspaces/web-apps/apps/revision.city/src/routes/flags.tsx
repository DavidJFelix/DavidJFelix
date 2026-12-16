import {createFileRoute} from '@tanstack/react-router'

import diffsCss from '@/diffs/diffs.css?url'
import {FlagsPage} from '@/flags/flags-page'
import {site} from '@/site'

export const Route = createFileRoute('/flags')({
  head: () => ({
    meta: [{title: `Flags · ${site.title}`}, {name: 'robots', content: 'noindex'}],
    links: [{rel: 'stylesheet', href: diffsCss}],
  }),
  component: FlagsPage,
})
