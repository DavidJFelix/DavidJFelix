### chore(tooling): run the oxlint built-ins that match Biome rules

The root `.oxlintrc.jsonc` turns on the built-in rules that match five of the JavaScript rules that
Biome still runs: `prefer-arrow-callback`, `typescript/dot-notation`, `no-useless-computed-key`,
`typescript/prefer-optional-chain`, `no-cond-assign`, `no-return-assign`, `no-multi-assign`, and
`typescript/consistent-type-exports`. `prefer-arrow-callback` allows a named callback, because
`memo(function Card() {})` gives React DevTools the component name. The new rules found two optional
chains in revision.city, and both are fixed.

Probe files show that each match has gaps. For example, `prefer-arrow-callback` reads only call
arguments, and the type-aware rules do not run on `.astro`, `.svelte`, or `.vue` files. The Biome
rules stay until the local oxlint plugin covers those gaps.

The Joy of React projects now run the type-aware rules too. TypeScript infers the types of their
plain JavaScript, so they need no `tsconfig.json`. This found an effect in project-toast that
returned a cleanup function on only one path.
