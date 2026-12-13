# @davidjfelix/tsconfig

The TypeScript compiler options that the web apps and the shared packages share. A member extends
the base when its framework does not generate its `tsconfig.json`. The member keeps only what is its
own: `include`, `exclude`, `paths`, and `types`.

```json
{
  "extends": "@davidjfelix/tsconfig/base.json",
  "include": ["**/*.ts", "**/*.tsx"],
  "exclude": ["node_modules", "dist"],
  "compilerOptions": {
    "types": ["vite/client"]
  }
}
```

Declare the package as a dev dependency (`"@davidjfelix/tsconfig": "workspace:*"`), because the
isolated linker lets `tsc` resolve only what the member declares. Keep `include`, `exclude`, and
`paths` in the member's own file: TypeScript resolves them relative to the file that sets them.

The Astro, SvelteKit, and Nuxt apps extend the config that their framework generates instead.
