import {createServerFn} from '@tanstack/react-start'
import {deleteCookie, getCookie, setCookie} from '@tanstack/react-start/server'

import {storefrontQuery} from '@/lib/shopify/client.ts'
import {
  addToCartInputSchema,
  removeCartLineInputSchema,
  updateCartLineInputSchema,
  updateCartNoteInputSchema,
} from '@/lib/shopify/inputs.ts'
import {
  CART_CREATE_MUTATION,
  CART_LINES_ADD_MUTATION,
  CART_LINES_REMOVE_MUTATION,
  CART_LINES_UPDATE_MUTATION,
  CART_NOTE_UPDATE_MUTATION,
  CART_QUANTITY_QUERY,
  CART_QUERY,
  type Cart,
} from '@/lib/shopify/queries.ts'

const CART_COOKIE = 'forzamonica-cart-id'
const CART_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30

interface CartMutationPayload {
  cart: Cart | null
  userErrors: Array<{field: string[] | null; message: string}>
}

// Shared recovery semantics for every cart mutation. Transport and GraphQL
// failures throw in storefrontQuery before this runs, keeping the cookie (and
// the user's cart) intact for a retry. Shopify user errors (sold out, invalid
// variant, ...) throw with the API's message regardless of whether a cart
// came back. Only a clean null -- the mutation ran without errors but Shopify
// no longer has the cart -- means the id is stale; drop the cookie and return
// null for the caller to recover from.
function resolveCartMutation(payload: CartMutationPayload): Cart | null {
  if (payload.userErrors.length > 0) {
    throw new Error(payload.userErrors.map((e) => e.message).join('; '))
  }
  if (!payload.cart) {
    deleteCookie(CART_COOKIE)
    return null
  }
  return payload.cart
}

function rememberCartId(cartId: string) {
  setCookie(CART_COOKIE, cartId, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    maxAge: CART_COOKIE_MAX_AGE_SECONDS,
  })
}

export const fetchCart = createServerFn().handler(async (): Promise<Cart | null> => {
  const cartId = getCookie(CART_COOKIE)
  if (!cartId) {
    return null
  }
  const data = await storefrontQuery<{cart: Cart | null}>(CART_QUERY, {cartId})
  if (!data.cart) {
    // Shopify no longer has this cart (expired or invalid) -- drop the cookie
    // so the next add-to-cart creates a fresh one.
    deleteCookie(CART_COOKIE)
  }
  return data.cart
})

// Powers the header badge, so it runs on every navigation (root route
// loader): no cookie means no Shopify round trip, and a stale cart id is left
// for fetchCart or the next mutation to clean up -- this read stays cheap and
// side-effect free.
export const fetchCartQuantity = createServerFn().handler(async (): Promise<number> => {
  const cartId = getCookie(CART_COOKIE)
  if (!cartId) {
    return 0
  }
  const data = await storefrontQuery<{cart: {totalQuantity: number} | null}>(CART_QUANTITY_QUERY, {
    cartId,
  })
  return data.cart?.totalQuantity ?? 0
})

export const addToCart = createServerFn({method: 'POST'})
  .validator(addToCartInputSchema)
  .handler(async ({data: {variantId, quantity}}): Promise<Cart> => {
    const lines = [{merchandiseId: variantId, quantity}]
    const cartId = getCookie(CART_COOKIE)
    if (cartId) {
      const data = await storefrontQuery<{cartLinesAdd: CartMutationPayload}>(
        CART_LINES_ADD_MUTATION,
        {cartId, lines},
      )
      const cart = resolveCartMutation(data.cartLinesAdd)
      if (cart) {
        return cart
      }
      // Stale id: the cookie is already dropped -- create a fresh cart below.
    }
    const data = await storefrontQuery<{cartCreate: CartMutationPayload}>(CART_CREATE_MUTATION, {
      lines,
    })
    const cart = resolveCartMutation(data.cartCreate)
    if (!cart) {
      throw new Error('Cart creation failed')
    }
    rememberCartId(cart.id)
    return cart
  })

// Line mutations return null when the cart has expired (cookie dropped); the
// cart page re-runs its loader after every mutation, so a null here resolves
// to the empty-cart state rather than a stuck error loop.
export const updateCartLine = createServerFn({method: 'POST'})
  .validator(updateCartLineInputSchema)
  .handler(async ({data: {lineId, quantity}}): Promise<Cart | null> => {
    const cartId = getCookie(CART_COOKIE)
    if (!cartId) {
      return null
    }
    const data = await storefrontQuery<{cartLinesUpdate: CartMutationPayload}>(
      CART_LINES_UPDATE_MUTATION,
      {cartId, lines: [{id: lineId, quantity}]},
    )
    return resolveCartMutation(data.cartLinesUpdate)
  })

export const removeCartLine = createServerFn({method: 'POST'})
  .validator(removeCartLineInputSchema)
  .handler(async ({data: {lineId}}): Promise<Cart | null> => {
    const cartId = getCookie(CART_COOKIE)
    if (!cartId) {
      return null
    }
    const data = await storefrontQuery<{cartLinesRemove: CartMutationPayload}>(
      CART_LINES_REMOVE_MUTATION,
      {cartId, lineIds: [lineId]},
    )
    return resolveCartMutation(data.cartLinesRemove)
  })

// Backs the cart page's gift-note field; the note rides along to Shopify
// checkout with the cart.
export const updateCartNote = createServerFn({method: 'POST'})
  .validator(updateCartNoteInputSchema)
  .handler(async ({data: {note}}): Promise<Cart | null> => {
    const cartId = getCookie(CART_COOKIE)
    if (!cartId) {
      return null
    }
    const data = await storefrontQuery<{cartNoteUpdate: CartMutationPayload}>(
      CART_NOTE_UPDATE_MUTATION,
      {cartId, note},
    )
    return resolveCartMutation(data.cartNoteUpdate)
  })
