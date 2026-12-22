import {assert, asyncProperty, constantFrom, string} from 'fast-check'
import {expect, test} from 'vitest'

import {decodeBase64Url, encodeBase64Url} from '@/lib/base64'

import {
  decryptToken,
  encryptToken,
  openText,
  parseTokenKeyring,
  sealText,
  type TokenKeyring,
  type TokenKeyringProblem,
  type TokenPlace,
} from './token-cipher'

function base64Of(bytes: Uint8Array): string {
  return btoa(String.fromCodePoint(...bytes))
}

const KEY_TEXT = base64Of(new Uint8Array(32).fill(3))
const KEY_ONE = `1:${base64Of(new Uint8Array(32).fill(1))}`
const KEY_TWO = `2:${base64Of(new Uint8Array(32).fill(2))}`
const PLACE: TokenPlace = {userId: 'user-1', field: 'accessToken'}
const TOKEN = 'synthetic-access-token'
const READABLE = {isReadable: true, token: TOKEN}
const UNREADABLE = {isReadable: false}

async function keyringOf(secret: string): Promise<TokenKeyring> {
  const parsed = await parseTokenKeyring(secret)
  if (!parsed.isValid) {
    throw new Error(`The test secret is refused: ${parsed.problem}`)
  }
  return parsed.keyring
}

const keyring = await keyringOf(KEY_ONE)
const stored = await encryptToken({keyring, token: TOKEN, ...PLACE})

function changeByte(index: number): string {
  const bytes = decodeBase64Url(stored.ciphertext)
  return encodeBase64Url(bytes.with(index, ((bytes.at(index) ?? 0) + 1) % 256))
}

test('decrypts the token it encrypted', async () => {
  expect(await decryptToken({keyring, ...stored, ...PLACE})).toEqual(READABLE)
})

test('decrypts any token for any user id and field', async () => {
  await assert(
    asyncProperty(
      string({unit: 'binary'}),
      string(),
      constantFrom('accessToken', 'refreshToken'),
      async (token, userId, field) => {
        const encrypted = await encryptToken({keyring, token, userId, field})

        const decrypted = await decryptToken({keyring, ...encrypted, userId, field})

        expect(decrypted).toEqual({isReadable: true, token})
      },
    ),
  )
})

test('gives different stored text for two encryptions of the same token', async () => {
  const again = await encryptToken({keyring, token: TOKEN, ...PLACE})

  expect(again.ciphertext).not.toBe(stored.ciphertext)
})

test.each<[string, TokenPlace]>([
  ['another user id', {userId: 'user-2', field: 'accessToken'}],
  ['another field', {userId: 'user-1', field: 'refreshToken'}],
])('does not decrypt a ciphertext moved to %s', async (_case, place) => {
  expect(await decryptToken({keyring, ...stored, ...place})).toEqual(UNREADABLE)
})

test.each([
  ['a ciphertext with one changed byte in the nonce', changeByte(0)],
  ['a ciphertext with one changed byte in the encrypted token', changeByte(12)],
  ['a ciphertext with one changed byte in the tag', changeByte(-1)],
  ['empty text', ''],
  ['text cut by one character', stored.ciphertext.slice(0, -1)],
  ['text cut to the nonce', stored.ciphertext.slice(0, 16)],
  ['text cut inside the nonce', stored.ciphertext.slice(0, 8)],
  ['text that is not base64url', '%%%%'],
])('does not decrypt %s', async (_case, ciphertext) => {
  expect(await decryptToken({keyring, ...PLACE, keyVersion: 1, ciphertext})).toEqual(UNREADABLE)
})

test('decrypts a version 1 token after version 2 is added, and encrypts with version 2', async () => {
  const rotated = await keyringOf(`${KEY_ONE},${KEY_TWO}`)

  const fresh = await encryptToken({keyring: rotated, token: TOKEN, ...PLACE})

  expect(await decryptToken({keyring: rotated, ...stored, ...PLACE})).toEqual(READABLE)
  expect(fresh.keyVersion).toBe(2)
  expect(await decryptToken({keyring: rotated, ...fresh, ...PLACE})).toEqual(READABLE)
})

test('opens a token as text with the user id and field as its context', async () => {
  expect(await openText({keyring, ...stored, context: [PLACE.userId, PLACE.field]})).toEqual({
    isReadable: true,
    text: TOKEN,
  })
})

test('opens sealed text only with the context it was sealed with', async () => {
  const context = ['oauth-state', 'revision.city']
  const sealed = await sealText({keyring, text: 'synthetic-state', context})

  expect(await openText({keyring, ...sealed, context})).toEqual({
    isReadable: true,
    text: 'synthetic-state',
  })
  expect(await openText({keyring, ...sealed, context: ['oauth-state', 'other.example']})).toEqual(
    UNREADABLE,
  )
  expect(
    await decryptToken({keyring, ...sealed, userId: 'oauth-state', field: 'accessToken'}),
  ).toEqual(UNREADABLE)
})

test('does not decrypt a token whose key version was dropped', async () => {
  const withoutVersionOne = await keyringOf(KEY_TWO)

  expect(await decryptToken({keyring: withoutVersionOne, ...stored, ...PLACE})).toEqual(UNREADABLE)
})

test('reads entries in any order with spaces around them, and encrypts with the highest version', async () => {
  const spaced = await keyringOf(` 2 : ${KEY_TWO.slice(2)} ,\n${KEY_ONE}\n`)

  const fresh = await encryptToken({keyring: spaced, token: TOKEN, ...PLACE})

  expect([...spaced.keysByVersion.keys()]).toEqual([2, 1])
  expect(fresh.keyVersion).toBe(2)
})

test.each<[string, string | undefined, TokenKeyringProblem]>([
  ['a missing secret', undefined, 'empty'],
  ['an empty secret', '', 'empty'],
  ['a secret of spaces', '  \n', 'empty'],
  ['a key without a version', KEY_TEXT, 'malformed-entry'],
  ['an empty entry', `${KEY_ONE},`, 'malformed-entry'],
  ['an entry with two separators', `${KEY_ONE}:3`, 'malformed-entry'],
  ['version 0', `0:${KEY_TEXT}`, 'invalid-version'],
  ['a negative version', `-1:${KEY_TEXT}`, 'invalid-version'],
  ['a fractional version', `1.5:${KEY_TEXT}`, 'invalid-version'],
  ['a version with a leading zero', `01:${KEY_TEXT}`, 'invalid-version'],
  ['a version that is not a safe integer', `9007199254740993:${KEY_TEXT}`, 'invalid-version'],
  ['an empty version', `:${KEY_TEXT}`, 'invalid-version'],
  ['a key of 31 bytes', `1:${base64Of(new Uint8Array(31))}`, 'invalid-key'],
  ['a key of 33 bytes', `1:${base64Of(new Uint8Array(33))}`, 'invalid-key'],
  ['a key that is not base64', '1:%%%%', 'invalid-key'],
  ['an empty key', '1:', 'invalid-key'],
  ['a version listed twice', `${KEY_ONE},1:${KEY_TEXT}`, 'duplicate-version'],
])('refuses %s', async (_case, secret, problem) => {
  expect(await parseTokenKeyring(secret)).toEqual({isValid: false, problem})
})
