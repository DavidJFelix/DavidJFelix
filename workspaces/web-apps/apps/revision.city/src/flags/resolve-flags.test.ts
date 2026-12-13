import {expect, test} from 'vitest'
import {encodeFlagOverrides, FLAG_OVERRIDES_COOKIE} from './flag-overrides'
import {FLAG_NAMES, type FlagDefinitions} from './flags'
import {evaluateFlags, resolveFlags, toFlagEnvironment} from './resolve-flags'

const DEFINITIONS: FlagDefinitions<'local-only' | 'everywhere' | 'nowhere'> = {
  'local-only': {description: 'Local', defaults: {local: true, preview: false, production: false}},
  everywhere: {description: 'All', defaults: {local: true, preview: true, production: true}},
  nowhere: {description: 'None', defaults: {local: false, preview: false, production: false}},
}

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

test.each([
  ['local', ['local-only', 'everywhere']],
  ['preview', ['everywhere']],
  ['production', ['everywhere']],
] as const)('evaluateFlags turns on the flags whose default is on in %s', (environment, on) => {
  expect(evaluateFlags({definitions: DEFINITIONS, environment, overrides: new Map()})).toEqual(
    new Set(on),
  )
})

test('evaluateFlags lets an override win over the default in both directions', () => {
  const overrides = new Map([
    ['everywhere', false],
    ['nowhere', true],
  ] as const)

  expect(evaluateFlags({definitions: DEFINITIONS, environment: 'production', overrides})).toEqual(
    new Set(['nowhere']),
  )
})

function requestWithCookie(cookie: string): Request {
  return new Request('https://revision.city/diffs', {headers: {cookie}})
}

test.each([true, false])(
  'resolveFlags reads the flag-overrides cookie that turns every flag %s',
  (isOn) => {
    const overrides = Object.fromEntries(FLAG_NAMES.map((name) => [name, isOn]))
    const request = requestWithCookie(
      `other=1; ${FLAG_OVERRIDES_COOKIE}=${encodeFlagOverrides(overrides)}`,
    )

    expect(resolveFlags({request})).toEqual(new Set(isOn ? FLAG_NAMES : []))
  },
)
