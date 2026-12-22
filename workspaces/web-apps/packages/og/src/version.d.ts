// The type surface of ./version.ts for consumers. The implementation imports
// `cloudflare:workers`, which not every app's types declare, so the exports
// map hands TypeScript this declaration instead of the source.
/**
 * The id of the Worker version that serves the request, for the `version` of `ogCard` and
 * `ogCards`. It comes from the version metadata binding `CF_VERSION_METADATA`, and is `undefined`
 * when the binding is absent or has no id.
 */
export declare const readDeployedVersion: () => Promise<string | undefined>
