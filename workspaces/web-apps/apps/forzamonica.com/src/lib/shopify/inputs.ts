import {z} from 'zod'

import {MAX_LINE_QUANTITY, MAX_NOTE_CODE_POINTS} from './limits'

const MAX_ID_LENGTH = 255
const MAX_HANDLE_LENGTH = 255

// Format: https://shopify.dev/docs/api/usage/gids. A cart line ID can carry a query part.
function shopifyGid(type: 'CartLine' | 'ProductVariant') {
  return z
    .string()
    .max(MAX_ID_LENGTH)
    .regex(new RegExp(String.raw`^gid://shopify/${type}/[\w.~%-]+(?:\?[\w.~%=&+/-]+)?$`))
}

const lineQuantity = z.int().min(1).max(MAX_LINE_QUANTITY)

export const addToCartInput = z.object({
  variantId: shopifyGid('ProductVariant'),
  quantity: lineQuantity,
})

export const updateCartLineInput = z.object({
  lineId: shopifyGid('CartLine'),
  quantity: lineQuantity,
})

export const removeCartLineInput = z.object({lineId: shopifyGid('CartLine')})

// A code point is at most two UTF-16 units, so no valid note is over this length.
const MAX_NOTE_LENGTH = 2 * MAX_NOTE_CODE_POINTS

export const updateCartNoteInput = z.object({
  note: z
    .string()
    .max(MAX_NOTE_LENGTH, {abort: true})
    .refine((note) => Array.from(note).length <= MAX_NOTE_CODE_POINTS, {
      error: `A cart note holds at most ${MAX_NOTE_CODE_POINTS} characters`,
    }),
})

export const fetchProductInput = z.string()

// A Shopify handle holds letters, numbers, and hyphens. The underscore and combining marks (\p{M})
// are extra, so that no real handle is refused.
const productHandle = z
  .string()
  .max(MAX_HANDLE_LENGTH)
  .regex(/^[\p{L}\p{M}\p{N}_-]+$/u)

export function isProductHandle(handle: string): boolean {
  return productHandle.safeParse(handle).success
}
