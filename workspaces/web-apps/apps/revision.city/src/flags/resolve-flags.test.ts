import {encodeFlagOverrides, FLAG_OVERRIDES_COOKIE} from '@davidjfelix/flags'
import {expect, test} from 'vitest'
import {FLAG_NAMES, type FlagName} from './flags'
import {resolveFlags, toFlagEnvironment} from './resolve-flags'

test.each([
  ['the vite dev server', {isDevServer: true, deployEnv: undefined}, 'local'],
  ['the vite dev server for the dev worker', {isDevServer: true, deployEnv: 'dev'}, 'local'],
  [
    'a build for the dev worker and the previews',
    {isDevServer: false, deployEnv: 'dev'},
    'preview',
  ],
  ['a production build', {isDevServer: false, deployEnv: ''}, 'production'],
  ['a build with no deploy environment', {isDevServer: false, deployEnv: undefined}, 'production'],
] as const)('toFlagEnvironment calls %s %s', (_name, params, environment) => {
  expect(toFlagEnvironment(params)).toBe(environment)
})

test.each([true, false])(
  'resolveFlags reads the flag-overrides cookie that turns every flag %s',
  (isOn) => {
    const overrides = encodeFlagOverrides<FlagName>(
      Object.fromEntries(FLAG_NAMES.map((name) => [name, isOn])),
    )
    const request = new Request('https://revision.city/diffs', {
      headers: {cookie: `other=1; ${FLAG_OVERRIDES_COOKIE}=${overrides}`},
    })

    expect(resolveFlags({request})).toEqual(new Set(isOn ? FLAG_NAMES : []))
  },
)
