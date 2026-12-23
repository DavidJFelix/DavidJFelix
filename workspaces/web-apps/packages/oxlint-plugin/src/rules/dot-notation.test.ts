import {testRule} from '../test-rule.ts'
import {dotNotation} from './dot-notation.ts'

testRule({
  name: 'dot-notation',
  rule: dotNotation,
  filename: 'file.astro',
  valid: ['a.b', 'a[b]', "a['b-c']", 'a[0]', "a['']", {code: "a['b']", filename: 'file.ts'}],
  invalid: [
    "a['b']",
    "a?.['b']",
    'a[`b`]',
    "a['$b_1']",
    {code: "a['b']", filename: 'file.svelte'},
    {code: "a['b']", filename: 'file.vue'},
  ],
})
