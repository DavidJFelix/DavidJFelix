import {expect, test} from 'vitest'
import {resolveSentryEnvironment} from './config'

test('resolveSentryEnvironment uses the deploy environment when set', () => {
  expect(resolveSentryEnvironment('dev')).toBe('dev')
})

test('resolveSentryEnvironment is production when the deploy environment is unset', () => {
  expect(resolveSentryEnvironment(undefined)).toBe('production')
})

test('resolveSentryEnvironment is production when the deploy environment is blank', () => {
  expect(resolveSentryEnvironment('  ')).toBe('production')
})
