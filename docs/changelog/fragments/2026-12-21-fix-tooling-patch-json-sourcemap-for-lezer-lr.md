### fix(tooling): patch Parcel's JSON parser for @lezer/lr 1.4.14

The lezer update of #1386 moved `@lezer/lr` to 1.4.14, which throws on a dialect name that the
grammar does not define. Earlier versions ignored the unknown name. Parcel reads every package.json
through `@mischnic/json-sourcemap` 0.1.1, which asks for a `json` dialect that its grammar never
had. The Parcel builds of both joy-of-react projects failed with "Undefined dialect json specified".

`@mischnic/json-sourcemap` has had no release since 2023, so the fix is a `bun patch`.
`patches/mischnic-json-sourcemap.patch` makes it pass no dialect for plain JSON, which parses the
same way. The root package.json `patchedDependencies` field applies the patch. `patches/**` is now a
turbo global dependency and a path filter of every workflow that runs turbo over the web apps. The
tooling standard has a "Patched packages" rule.
