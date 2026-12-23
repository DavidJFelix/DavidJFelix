import type {Context} from '@oxlint/plugins'
import {vi} from 'vitest'

import {testRule} from '../test-rule.ts'
import {consistentTypeExports} from './consistent-type-exports.ts'

// The rule tester cannot parse types in a file that does not end in `.ts`.
vi.mock('../template-files.ts', () => ({
  isTemplateFile: ({filename}: Context) => /\.(?:astro|svelte|vue)\.ts$/u.test(filename),
}))

testRule({
  name: 'consistent-type-exports',
  rule: consistentTypeExports,
  filename: 'file.ts',
  valid: [
    "export type {A} from 'a'",
    "export {type A, b} from 'a'",
    "export * from 'a'",
    'export {}',
    'export const a = 1',
    "import type {A} from 'a'; export {A}",
    {code: "import type {A} from 'a'; export type {A}", filename: 'file.astro.ts'},
    {code: "import {type A, b} from 'a'; export {type A, b}", filename: 'file.astro.ts'},
    {code: 'class A {} interface A {} export {A}', filename: 'file.astro.ts'},
    {code: 'export {a}', filename: 'file.astro.ts'},
    {code: "export {A, 'b' as c} from 'a'", filename: 'file.astro.ts'},
  ],
  invalid: [
    "export {type A} from 'a'",
    "import type {A} from 'a'; export {type A}",
    "export {type A, type B as C} from 'a'",
    {code: "export {type A} from 'a'", filename: 'file.vue.ts'},
    {code: "import type {A} from 'a'; export {A}", filename: 'file.vue.ts'},
    {code: "import type A from 'a'; export {A}", filename: 'file.astro.ts'},
    {code: "import {type A, b} from 'a'; export {A, b}", filename: 'file.astro.ts'},
    {code: 'interface A {} export {A}', filename: 'file.svelte.ts'},
    {code: 'type A = 1; export {A}', filename: 'file.svelte.ts'},
  ],
})
