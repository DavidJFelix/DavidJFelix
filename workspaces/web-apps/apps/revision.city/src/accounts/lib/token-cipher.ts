import {isNullish} from '@/diffs/lib/nullish'
import {decodeBase64, decodeBase64Url, encodeBase64Url} from '@/lib/base64'

const KEY_BYTES = 32
const NONCE_BYTES = 12
const KEY_VERSION_PATTERN = /^[1-9]\d*$/u

export type TokenField = 'accessToken' | 'refreshToken'

export interface TokenPlace {
  userId: string
  field: TokenField
}

interface VersionedKey {
  version: number
  key: CryptoKey
}

export interface TokenKeyring {
  newestKey: VersionedKey
  keysByVersion: ReadonlyMap<number, CryptoKey>
}

export type TokenKeyringProblem =
  | 'empty'
  | 'malformed-entry'
  | 'invalid-version'
  | 'invalid-key'
  | 'duplicate-version'

export type ParsedTokenKeyring =
  | {isValid: true; keyring: TokenKeyring}
  | {isValid: false; problem: TokenKeyringProblem}

interface KeyEntry {
  version: number
  keyBytes: Uint8Array<ArrayBuffer>
}

export async function parseTokenKeyring(secret: string | undefined): Promise<ParsedTokenKeyring> {
  if (isNullish(secret) || secret.trim() === '') {
    return {isValid: false, problem: 'empty'}
  }
  const entries = secret.split(',').map(parseKeyEntry)
  const problem = entries.find((entry) => typeof entry === 'string')
  if (!isNullish(problem)) {
    return {isValid: false, problem}
  }
  const validEntries = entries.filter((entry) => typeof entry !== 'string')
  const versions = new Set(validEntries.map(({version}) => version))
  if (versions.size !== validEntries.length) {
    return {isValid: false, problem: 'duplicate-version'}
  }
  const keys = await Promise.all(validEntries.map(importKeyEntry))
  const newestKey = keys.reduce((newest, key) => (key.version > newest.version ? key : newest))
  const keysByVersion = new Map(keys.map(({version, key}) => [version, key]))
  return {isValid: true, keyring: {newestKey, keysByVersion}}
}

function parseKeyEntry(entry: string): KeyEntry | TokenKeyringProblem {
  const parts = entry.split(':').map((part) => part.trim())
  if (parts.length !== 2) {
    return 'malformed-entry'
  }
  const [versionText, keyText] = parts
  const version = Number(versionText)
  if (!KEY_VERSION_PATTERN.test(versionText) || !Number.isSafeInteger(version)) {
    return 'invalid-version'
  }
  const keyBytes = decodeKey(keyText)
  if (keyBytes?.length !== KEY_BYTES) {
    return 'invalid-key'
  }
  return {version, keyBytes}
}

function decodeKey(keyText: string): Uint8Array<ArrayBuffer> | undefined {
  try {
    return decodeBase64(keyText)
  } catch {
    return undefined
  }
}

async function importKeyEntry({version, keyBytes}: KeyEntry): Promise<VersionedKey> {
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ])
  return {version, key}
}

export interface EncryptTokenParams extends TokenPlace {
  keyring: TokenKeyring
  token: string
}

export interface EncryptedToken {
  ciphertext: string
  keyVersion: number
}

export async function encryptToken({
  keyring,
  token,
  ...place
}: EncryptTokenParams): Promise<EncryptedToken> {
  const {version, key} = keyring.newestKey
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES))
  const sealed = await crypto.subtle.encrypt(
    {name: 'AES-GCM', iv: nonce, additionalData: associatedData(place)},
    key,
    new TextEncoder().encode(token),
  )
  return {
    ciphertext: encodeBase64Url(new Uint8Array([...nonce, ...new Uint8Array(sealed)])),
    keyVersion: version,
  }
}

export interface DecryptTokenParams extends TokenPlace, EncryptedToken {
  keyring: TokenKeyring
}

export type DecryptedToken = {isReadable: true; token: string} | {isReadable: false}

const UNREADABLE: DecryptedToken = {isReadable: false}

export async function decryptToken({
  keyring,
  ciphertext,
  keyVersion,
  ...place
}: DecryptTokenParams): Promise<DecryptedToken> {
  const key = keyring.keysByVersion.get(keyVersion)
  if (isNullish(key)) {
    return UNREADABLE
  }
  try {
    const bytes = decodeBase64Url(ciphertext)
    const plaintext = await crypto.subtle.decrypt(
      {name: 'AES-GCM', iv: bytes.subarray(0, NONCE_BYTES), additionalData: associatedData(place)},
      key,
      bytes.subarray(NONCE_BYTES),
    )
    return {isReadable: true, token: new TextDecoder().decode(plaintext)}
  } catch {
    return UNREADABLE
  }
}

// A change to these bytes makes every stored token unreadable.
function associatedData({userId, field}: TokenPlace): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(JSON.stringify([userId, field]))
}
