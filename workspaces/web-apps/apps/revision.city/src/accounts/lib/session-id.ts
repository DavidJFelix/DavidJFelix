import {isNullish} from '@/diffs/lib/nullish'
import {encodeBase64Url} from '@/lib/base64'
import {sha256Hex} from '@/reviews/lib/sha256'

const SESSION_ID_BYTES = 32
const SESSION_ID_LENGTH = Math.ceil((SESSION_ID_BYTES * 4) / 3)
const BASE64URL_PATTERN = /^[\w-]+$/u

export function createSessionId(): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(SESSION_ID_BYTES)))
}

export function hashSessionId(sessionId: string): Promise<string> {
  return sha256Hex(sessionId)
}

export function readSessionId(cookieValue: string | undefined): string | undefined {
  if (
    isNullish(cookieValue) ||
    cookieValue.length !== SESSION_ID_LENGTH ||
    !BASE64URL_PATTERN.test(cookieValue)
  ) {
    return undefined
  }
  return cookieValue
}
