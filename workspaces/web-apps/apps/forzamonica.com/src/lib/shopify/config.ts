const DEFAULT_API_URL = 'https://mock.shop/api'

interface StorefrontEnv {
  SHOPIFY_STOREFRONT_API_URL?: string
  SHOPIFY_STOREFRONT_PUBLIC_TOKEN?: string
}

export async function storefrontConfig(): Promise<{url: string; token?: string}> {
  // Dynamic import: `cloudflare:workers` only resolves in the workerd SSR
  // environment, and this keeps it out of the client bundle entirely.
  const {env} = await import('cloudflare:workers')
  const vars = env as StorefrontEnv
  return {
    url: vars.SHOPIFY_STOREFRONT_API_URL ?? DEFAULT_API_URL,
    token: vars.SHOPIFY_STOREFRONT_PUBLIC_TOKEN,
  }
}
