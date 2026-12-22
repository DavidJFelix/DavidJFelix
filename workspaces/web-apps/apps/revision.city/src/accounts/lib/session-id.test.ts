import {createHash} from 'node:crypto'

import {assert, property, uint8Array} from 'fast-check'
import {expect, test} from 'vitest'

import {decodeBase64Url, encodeBase64Url} from '@/lib/base64'

import {createSessionId, hashSessionId, readSessionId} from './session-id'

test('creates a session id of 256 bits as base64url text', () => {
  const sessionId = createSessionId()

  expect(decodeBase64Url(sessionId)).toHaveLength(32)
  expect(sessionId).toMatch(/^[\w-]{43}$/u)
})

test('creates a different session id each time', () => {
  const sessionIds = new Set(Array.from({length: 100}, createSessionId))

  expect(sessionIds.size).toBe(100)
})

test('hashes a session id to the same hex SHA-256 each time, which is not the id', async () => {
  const sessionId = createSessionId()

  const hash = await hashSessionId(sessionId)

  expect(hash).toBe(createHash('sha256').update(sessionId).digest('hex'))
  expect(await hashSessionId(sessionId)).toBe(hash)
  expect(hash).not.toBe(sessionId)
})

test('reads back every value with the shape of a session id', async () => {
  await assert(
    property(uint8Array({minLength: 32, maxLength: 32}), (bytes) => {
      const sessionId = encodeBase64Url(bytes)

      expect(readSessionId(sessionId)).toBe(sessionId)
    }),
  )
})

const VALID = 'A'.repeat(43)

test.each([
  ['a missing cookie', undefined],
  ['an empty value', ''],
  ['a value one character short', VALID.slice(1)],
  ['a value one character long', `${VALID}A`],
  ['a value with padding', `${VALID.slice(1)}=`],
  ['a value in the base64 alphabet', `${VALID.slice(2)}+/`],
  ['a value with a space', `${VALID.slice(1)} `],
  ['an old cookie with a token', encodeURIComponent(JSON.stringify({accessToken: VALID}))],
])('refuses %s', (_case, cookieValue) => {
  expect(readSessionId(cookieValue)).toBeUndefined()
})
