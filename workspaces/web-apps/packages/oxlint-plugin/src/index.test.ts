import {readFileSync} from 'node:fs'

import {expect, test} from 'vitest'

import plugin from './index.ts'

const rootConfig = readFileSync(new URL('../../../../../.oxlintrc.jsonc', import.meta.url), 'utf8')

test.each(Object.keys(plugin.rules))('the root config sets %s to error', (rule) => {
  expect(rootConfig).toContain(`"@davidjfelix/${rule}": "error"`)
})
