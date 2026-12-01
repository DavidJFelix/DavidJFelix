// wrangler.jsonc aliases `@effect/platform-node` to this module. The index of
// that package loads Node HTTP modules that call `createRequire(import.meta.url)`
// at load time. In workerd, `import.meta.url` is undefined. The workerd build of
// `@opencode/server` 2.4.2 uses only `NodeHttpServerRequest` from the index. If
// it imports another name, the Worker build fails.
export * as NodeHttpServerRequest from '@effect/platform-node/NodeHttpServerRequest'
