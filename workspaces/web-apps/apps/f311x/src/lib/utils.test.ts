import {expect, test} from 'vitest'
import {cn} from './utils'

test('cn merges class names into a single string', () => {
  expect(cn('a', 'b')).toBe('a b')
})

test('cn lets a later tailwind utility win on conflict', () => {
  expect(cn('px-2', 'px-4')).toBe('px-4')
})

test('cn skips falsey values', () => {
  expect(cn('a', false, null, undefined, 'b')).toBe('a b')
})

test('cn keeps a font-size token beside a text color', () => {
  expect(cn('text-code', 'text-primary')).toBe('text-code text-primary')
})

test('cn lets a later utility replace a theme token of the same kind', () => {
  expect(
    cn('text-button-sm rounded-button-xs animate-typing', 'text-sm rounded-lg animate-spin'),
  ).toBe('text-sm rounded-lg animate-spin')
  expect(cn('bg-shimmer translate-y-tooltip-arrow', 'bg-none translate-y-2')).toBe(
    'bg-none translate-y-2',
  )
})
