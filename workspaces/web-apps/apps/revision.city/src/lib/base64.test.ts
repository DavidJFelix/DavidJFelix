import {assert, property, uint8Array} from 'fast-check'
import {expect, test} from 'vitest'

import {decodeBase64, decodeBase64Url, encodeBase64Url} from './base64'

test('decodes the base64url text of any bytes back to the bytes', async () => {
  await assert(
    property(uint8Array(), (bytes) => {
      const text = encodeBase64Url(bytes)

      expect(text).toMatch(/^[\w-]*$/u)
      expect(decodeBase64Url(text)).toEqual(bytes)
    }),
  )
})

test('decodes padded base64 text', () => {
  expect(decodeBase64('+/8=')).toEqual(new Uint8Array([251, 255]))
})

test('throws on text that is not base64', () => {
  expect(() => decodeBase64('%%%%')).toThrow('Invalid character')
})
