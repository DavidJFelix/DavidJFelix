import {execValidator} from '@tanstack/react-start'
import {expect, test} from 'vitest'
import type {z} from 'zod'

import {
  addToCartInput,
  fetchProductInput,
  isProductHandle,
  removeCartLineInput,
  updateCartLineInput,
  updateCartNoteInput,
} from './inputs'

// From mock.shop, the store the app reads today.
const VARIANT_ID = 'gid://shopify/ProductVariant/43695710371862'
const LINE_ID = 'gid://shopify/CartLine/395985'
// The parameterized form of a global ID, with the cart in a query part.
const LINE_ID_WITH_CART =
  'gid://shopify/CartLine/3f9c2a1e-6b7d-4c8e-9f0a-1b2c3d4e5f60?cart=c1-0123456789abcdef0123456789abcdef'
const EMOJI = String.fromCodePoint(0x1f600)
const ACCENTED_HANDLE = `caf${String.fromCodePoint(0xe9)}-print`
const COMBINING_ACCENT_HANDLE = `cafe${String.fromCodePoint(0x301)}-print`

test.each<[string, z.ZodType, unknown]>([
  ['a mock.shop variant', addToCartInput, {variantId: VARIANT_ID, quantity: 1}],
  ['the largest quantity', addToCartInput, {variantId: VARIANT_ID, quantity: 999}],
  ['a mock.shop line', updateCartLineInput, {lineId: LINE_ID, quantity: 2}],
  [
    'an update of a line with its cart',
    updateCartLineInput,
    {lineId: LINE_ID_WITH_CART, quantity: 1},
  ],
  ['a line from the Shopify cart guide', removeCartLineInput, {lineId: 'gid://shopify/CartLine/1'}],
  ['a removal of a line with its cart', removeCartLineInput, {lineId: LINE_ID_WITH_CART}],
  ['an empty note', updateCartNoteInput, {note: ''}],
  ['a gift note', updateCartNoteInput, {note: 'Happy birthday, Sam!'}],
  ['a note at the limit', updateCartNoteInput, {note: 'a'.repeat(5000)}],
  ['a note of 5000 emoji', updateCartNoteInput, {note: EMOJI.repeat(5000)}],
  ['a handle', fetchProductInput, 'slides'],
  ['a malformed handle, which the handler answers as an unknown product', fetchProductInput, '..'],
])('accepts %s', async (_name, schema, input) => {
  await expect(execValidator(schema, input)).resolves.toEqual(input)
})

test.each<[string, unknown, string]>([
  ['a numeric variant', {variantId: 43695710371862, quantity: 1}, 'invalid_type'],
  ['an empty variant', {variantId: '', quantity: 1}, 'invalid_format'],
  [
    'a product in place of a variant',
    {variantId: 'gid://shopify/Product/1', quantity: 1},
    'invalid_format',
  ],
  ['an object in place of a variant', {variantId: {}, quantity: 1}, 'invalid_type'],
  [
    'a variant that is too long',
    {variantId: `${VARIANT_ID}${'1'.repeat(220)}`, quantity: 1},
    'too_big',
  ],
  ['a zero quantity', {variantId: VARIANT_ID, quantity: 0}, 'too_small'],
  ['a negative quantity', {variantId: VARIANT_ID, quantity: -1}, 'too_small'],
  ['a fractional quantity', {variantId: VARIANT_ID, quantity: 1.5}, 'invalid_type'],
  ['a quantity as text', {variantId: VARIANT_ID, quantity: '1'}, 'invalid_type'],
  ['a quantity over the limit', {variantId: VARIANT_ID, quantity: 1000}, 'too_big'],
  ['a missing quantity', {variantId: VARIANT_ID}, 'invalid_type'],
  ['no object', null, 'invalid_type'],
])('addToCart refuses %s', async (_name, input, code) => {
  await expect(execValidator(addToCartInput, input)).rejects.toThrow(`"code": "${code}"`)
})

test.each<[string, unknown, string]>([
  ['a variant in place of a line', {lineId: VARIANT_ID, quantity: 1}, 'invalid_format'],
  ['a zero quantity', {lineId: LINE_ID, quantity: 0}, 'too_small'],
  ['a negative quantity', {lineId: LINE_ID, quantity: -2}, 'too_small'],
])('updateCartLine refuses %s', async (_name, input, code) => {
  await expect(execValidator(updateCartLineInput, input)).rejects.toThrow(`"code": "${code}"`)
})

test.each<[string, unknown, string]>([
  ['a line with a space', {lineId: 'gid://shopify/CartLine/1 2'}, 'invalid_format'],
  ['a line with a fragment', {lineId: `${LINE_ID}#top`}, 'invalid_format'],
  ['an empty line', {lineId: ''}, 'invalid_format'],
  ['a line that is too long', {lineId: `${LINE_ID}?cart=${'c'.repeat(230)}`}, 'too_big'],
  ['an object in place of a line', {lineId: {id: LINE_ID}}, 'invalid_type'],
])('removeCartLine refuses %s', async (_name, input, code) => {
  await expect(execValidator(removeCartLineInput, input)).rejects.toThrow(`"code": "${code}"`)
})

test.each<[string, unknown, string]>([
  ['a numeric note', {note: 1}, 'invalid_type'],
  ['an object in place of a note', {note: {text: 'hi'}}, 'invalid_type'],
  ['a note over the limit', {note: 'a'.repeat(5001)}, 'custom'],
  ['a note of 5001 emoji', {note: EMOJI.repeat(5001)}, 'custom'],
])('updateCartNote refuses %s', async (_name, input, code) => {
  await expect(execValidator(updateCartNoteInput, input)).rejects.toThrow(`"code": "${code}"`)
})

test('updateCartNote refuses a note over 10,000 UTF-16 units before it counts the code points', async () => {
  const refusal = execValidator(updateCartNoteInput, {note: 'a'.repeat(10_001)})

  await expect(refusal).rejects.toThrow('"code": "too_big"')
  await expect(refusal).rejects.not.toThrow('"code": "custom"')
})

test.each<[string, unknown]>([
  ['a numeric handle', 1],
  ['an object in place of a handle', {handle: 'slides'}],
])('fetchProduct refuses %s', async (_name, input) => {
  await expect(execValidator(fetchProductInput, input)).rejects.toThrow('"code": "invalid_type"')
})

test.each<[string, string]>([
  ['a mock.shop handle', 'slides'],
  ['a handle with a number', 'potion-1'],
  ['a handle with an underscore', 'gift_card'],
  ['a handle with an accented letter', ACCENTED_HANDLE],
  ['a handle with a combining accent', COMBINING_ACCENT_HANDLE],
  ['a handle at the limit', 'a'.repeat(255)],
])('%s can be a product handle', (_name, handle) => {
  expect(isProductHandle(handle)).toBe(true)
})

test.each<[string, string]>([
  ['an empty handle', ''],
  ['a handle that is too long', 'a'.repeat(256)],
  ['a handle with a space', 'blue slides'],
  ['a handle with a path', '../cart'],
  ['a handle with a dot', 'slides.json'],
])('%s cannot be a product handle', (_name, handle) => {
  expect(isProductHandle(handle)).toBe(false)
})
