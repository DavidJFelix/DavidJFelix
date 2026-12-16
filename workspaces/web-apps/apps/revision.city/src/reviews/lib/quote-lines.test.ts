import {expect, test} from 'vitest'
import {parsePatchHunks} from './patch-hunks'
import {findQuoteLines} from './quote-lines'

const hunks = parsePatchHunks(
  [
    '@@ -10,5 +10,6 @@',
    ' function total(items) {',
    '-  let sum = 0',
    '+  let sum = start',
    '+  const count = items.length',
    '   return sum',
    ' }',
    '@@ -40,3 +41,4 @@',
    ' function reset() {',
    '+',
    '   sum = undefined',
    ' }',
  ].join('\n'),
)

test('findQuoteLines gives the new-file lines of a quote that spans a removed line', () => {
  const quote = 'function total(items) {\n  let sum = start'
  expect(findQuoteLines({quote, hunks})).toEqual({first: 10, last: 11})
})

test('findQuoteLines finds a quote with another indent, other spaces, and a part of a line', () => {
  expect(findQuoteLines({quote: '    const   count = items.length\r\nreturn', hunks})).toEqual({
    first: 12,
    last: 13,
  })
})

test('findQuoteLines matches an empty quoted line only to an empty line', () => {
  expect(findQuoteLines({quote: 'function reset() {\n\nsum = undefined', hunks})).toEqual({
    first: 41,
    last: 43,
  })
  expect(findQuoteLines({quote: 'function total(items) {\n\nconst count', hunks})).toBeUndefined()
})

test('findQuoteLines gives no lines for a quote that is in two places', () => {
  expect(findQuoteLines({quote: '}', hunks})).toBeUndefined()
})

test('findQuoteLines gives no lines for a quote without text, also with one empty line in the hunks', () => {
  expect(findQuoteLines({quote: ' \n ', hunks})).toBeUndefined()
})

test('findQuoteLines gives no lines for a removed line, a quote across two hunks, and a quote past the end', () => {
  expect(findQuoteLines({quote: 'let sum = 0', hunks})).toBeUndefined()
  expect(findQuoteLines({quote: 'return sum\n}\nfunction reset() {', hunks})).toBeUndefined()
  expect(findQuoteLines({quote: 'sum = undefined\n}\nmore', hunks})).toBeUndefined()
})
