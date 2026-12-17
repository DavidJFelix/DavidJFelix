// Minimal Storefront API GraphQL client. Plain fetch keeps it portable across
// mock.shop (no auth) and a real store (public token header) -- cutover is
// config-only, no code change. Only ever runs inside server functions, so the
// token never reaches the client bundle.

import {storefrontConfig} from '@/lib/shopify/config.ts'

const STOREFRONT_TIMEOUT_MS = 10_000

export class StorefrontError extends Error {}

export async function storefrontQuery<TData>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<TData> {
  const {url, token} = await storefrontConfig()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), STOREFRONT_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? {'X-Shopify-Storefront-Access-Token': token} : {}),
      },
      body: JSON.stringify({query, variables}),
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new StorefrontError(`Storefront API returned ${response.status}`)
    }
    const result = (await response.json()) as {
      data?: TData
      errors?: Array<{message: string}>
    }
    if (result.errors?.length) {
      throw new StorefrontError(result.errors.map((e) => e.message).join('; '))
    }
    if (!result.data) {
      throw new StorefrontError('Storefront API returned no data')
    }
    return result.data
  } catch (error) {
    if (controller.signal.aborted) {
      throw new StorefrontError(
        `Storefront API did not answer within ${STOREFRONT_TIMEOUT_MS / 1000} seconds`,
        {cause: error},
      )
    }
    throw error
  } finally {
    clearTimeout(timeout)
  }
}
