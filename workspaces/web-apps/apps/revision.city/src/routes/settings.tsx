import {createFileRoute} from '@tanstack/react-router'

import diffsCss from '@/diffs/diffs.css?url'
import {SettingsPage} from '@/settings/settings-page'
import {site} from '@/site'

export const Route = createFileRoute('/settings')({
  head: () => ({
    meta: [{title: `Settings · ${site.title}`}, {name: 'robots', content: 'noindex'}],
    links: [{rel: 'stylesheet', href: diffsCss}],
  }),
  component: SettingsPage,
})
