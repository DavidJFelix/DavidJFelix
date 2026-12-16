import {expect, test} from 'vitest'
import {FLAG_OVERRIDES_HEADER} from './flags'
import {fromHeader} from './header'

test('fromHeader reads the x-flag-overrides header', () => {
  const request = new Request('https://example.com/', {headers: {[FLAG_OVERRIDES_HEADER]: 'abc'}})

  expect(fromHeader()(request)).toBe('abc')
})

test('fromHeader reads nothing from a request without the header that it gets', () => {
  const request = new Request('https://example.com/', {headers: {[FLAG_OVERRIDES_HEADER]: 'abc'}})

  expect(fromHeader({name: 'x-mine'})(request)).toBeUndefined()
})
