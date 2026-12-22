import {assert, integer, oneof, property, string} from 'fast-check'
import {expect, test} from 'vitest'

import {countJSONStringBytes} from './diff-file-expansion'

const HIGH_SURROGATE = String.fromCharCode(0xdbff)
const LOW_SURROGATE = String.fromCharCode(0xdc00)

function jsonStringBytes(text: string): number {
  return new TextEncoder().encode(JSON.stringify(text)).byteLength - 2
}

test.each([
  {name: 'plain ASCII', text: 'export const a = 1'},
  {name: 'a quote', text: '"'},
  {name: 'a backslash', text: '\\'},
  {name: 'a backspace', text: '\b'},
  {name: 'a tab', text: '\t'},
  {name: 'a newline', text: '\n'},
  {name: 'a form feed', text: '\f'},
  {name: 'a carriage return', text: '\r'},
  {name: 'a NUL', text: String.fromCodePoint(0x00)},
  {name: 'an escape', text: String.fromCodePoint(0x1b)},
  {name: 'U+007F', text: String.fromCodePoint(0x7f)},
  {name: 'two-byte characters at the ends of their range', text: String.fromCodePoint(0x80, 0x7ff)},
  {name: 'three-byte characters', text: String.fromCodePoint(0x800, 0x20ac, 0xffff)},
  {
    name: 'an emoji and the first and last pairs',
    text: String.fromCodePoint(0x1f600, 0x10000, 0x10ffff),
  },
  {name: 'a lone high surrogate', text: `a${HIGH_SURROGATE}b`},
  {name: 'a lone low surrogate', text: `a${LOW_SURROGATE}b`},
  {name: 'a low surrogate before a high one', text: `${LOW_SURROGATE}${HIGH_SURROGATE}`},
  {
    name: 'a high surrogate before a pair',
    text: `${HIGH_SURROGATE}${HIGH_SURROGATE}${LOW_SURROGATE}`,
  },
  {name: 'U+FFFD', text: String.fromCodePoint(0xfffd)},
])('counts the JSON bytes of $name as JSON.stringify writes them', ({text}) => {
  expect(countJSONStringBytes(text, Infinity)).toBe(jsonStringBytes(text))
})

test('counts the JSON bytes of any UTF-16 text as JSON.stringify writes them', async () => {
  const anyCodeUnit = integer({min: 0, max: 0xffff}).map((code) => String.fromCharCode(code))
  const surrogate = integer({min: 0xd800, max: 0xdfff}).map((code) => String.fromCharCode(code))
  const anyText = string({unit: oneof(anyCodeUnit, surrogate)})

  await assert(
    property(anyText, (text) => {
      expect(countJSONStringBytes(text, Infinity)).toBe(jsonStringBytes(text))
    }),
  )
})

test('stops counting after the bound', () => {
  const nulBytes = String.fromCodePoint(0x00).repeat(1_000_000)

  expect(countJSONStringBytes(nulBytes, 10)).toBe(12)
})
