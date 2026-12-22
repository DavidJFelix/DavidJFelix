### chore(tooling): rename turbo.json to turbo.jsonc

GitHub showed the comments in `turbo.json` as errors, because it reads a `.json` file as strict
JSON. Turborepo and `eslint-plugin-turbo` also read `turbo.jsonc`, and GitHub shows that name as
JSON with Comments. [configuration-style.md](../../contributing/configuration-style.md) also prefers
JSONC to JSON.

The workflow path filters, the `lint` task inputs, the `bin/` test that reads the global
dependencies, and the docs now name `turbo.jsonc`. oxfmt adds trailing commas to the file, and
Turborepo accepts them.
