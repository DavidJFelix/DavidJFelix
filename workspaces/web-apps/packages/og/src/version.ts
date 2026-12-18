/**
 * The id of the Worker version that serves the request, for the `version` of `ogCard` and
 * `ogCards`. It comes from the version metadata binding `CF_VERSION_METADATA`, and is `undefined`
 * when the binding is absent or has no id.
 */
export const readDeployedVersion = async (): Promise<string | undefined> => {
  // `cloudflare:workers` resolves only in workerd, and SvelteKit's build
  // imports every route module in Node, so the import waits for a request.
  const {env} = await import('cloudflare:workers')
  const metadata = env.CF_VERSION_METADATA
  const id: unknown =
    typeof metadata === 'object' && metadata !== null ? Reflect.get(metadata, 'id') : undefined
  return typeof id === 'string' && id !== '' ? id : undefined
}
