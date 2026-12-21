import * as z from 'zod'

import {MAX_LINE_QUANTITY, MAX_NOTE_CODE_POINTS} from './limits'

const MAX_ID_LENGTH = 255
const MAX_HANDLE_LENGTH = 255

// Format: https://shopify.dev/docs/api/usage/gids. A cart line ID can carry a query part.
function shopifyGidPattern(type: 'CartLine' | 'ProductVariant'): RegExp {
  return new RegExp(String.raw`^gid://shopify/${type}/[\w.~%-]+(?:\?[\w.~%=&+/-]+)?$`)
}

const cartLineIdSchema = z.string().max(MAX_ID_LENGTH).regex(shopifyGidPattern('CartLine'))

const productVariantIdSchema = z
  .string()
  .max(MAX_ID_LENGTH)
  .regex(shopifyGidPattern('ProductVariant'))

const lineQuantitySchema = z.int().min(1).max(MAX_LINE_QUANTITY)

export const addToCartInputSchema = z.object({
  variantId: productVariantIdSchema,
  quantity: lineQuantitySchema,
})

export const updateCartLineInputSchema = z.object({
  lineId: cartLineIdSchema,
  quantity: lineQuantitySchema,
})

export const removeCartLineInputSchema = z.object({lineId: cartLineIdSchema})

export const updateCartNoteInputSchema = z.object({
  note: z
    .string()
    .max(MAX_NOTE_CODE_POINTS, `A cart note holds at most ${MAX_NOTE_CODE_POINTS} characters`),
})

export const fetchProductInputSchema = z.string()

// A Shopify handle holds letters, numbers, and hyphens. The underscore and combining marks (\p{M})
// are extra, so that no real handle is refused.
const productHandleSchema = z
  .string()
  .max(MAX_HANDLE_LENGTH)
  .regex(/^[\p{L}\p{M}\p{N}_-]+$/u)

export function isProductHandle(handle: string): boolean {
  return productHandleSchema.safeParse(handle).success
}
