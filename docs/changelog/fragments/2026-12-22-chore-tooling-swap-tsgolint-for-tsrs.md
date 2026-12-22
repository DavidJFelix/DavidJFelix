### chore(tooling): run the type-aware oxlint rules on tsrs instead of tsgolint

oxlint's type-aware rules now get their type information from `tsrs` 7.1.0, oxc's Rust port of the
TypeScript compiler. It replaces `oxlint-tsgolint` in the root catalog, in every workspace member
that declared it, and in the OpenCode harness. The rules and their levels do not change.

Measured on a 4-core cloud container, with no turbo cache:

| Run                                      | tsgolint 7.0.2009 | tsrs 7.1.0 |
| ---------------------------------------- | ----------------- | ---------- |
| `oxlint` in revision.city                | 170-174 s         | 5-8 s      |
| Peak memory of that run                  | about 9 GB        | 2.5 GB     |
| `turbo run lint --force`, all 31 members | 209 s             | 13-14 s    |

With every type-aware rule turned on, the two tools gave the same findings in every workspace member
except revision.city, which had three differences in about 3,000 findings. Only one of the three is
from a rule that the repo uses: `typescript/consistent-return`. tsgolint missed an async function
that returns a `Promise<void>` call on one path and reaches its end on another. typescript-eslint
reports the same code, so tsrs is correct. The two places (`diff-endpoint.ts` in revision.city and
`watch-reply.ts` in the OpenCode harness) now `await` the call and then return.
