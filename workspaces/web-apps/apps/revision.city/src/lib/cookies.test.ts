import {expect, test} from 'vitest'
import {parseCookies} from './cookies'

test('parseCookies gives no cookies for a request without a cookie header', () => {
  expect(parseCookies(null)).toEqual(new Map())
})

test('parseCookies reads each name and value and trims the space around them', () => {
  expect(parseCookies('first=1; second = two ;third=a=b')).toEqual(
    new Map([
      ['first', '1'],
      ['second', 'two'],
      ['third', 'a=b'],
    ]),
  )
})

test('parseCookies skips a pair that has no name', () => {
  expect(parseCookies('=orphan; flag; named=1')).toEqual(new Map([['named', '1']]))
})
