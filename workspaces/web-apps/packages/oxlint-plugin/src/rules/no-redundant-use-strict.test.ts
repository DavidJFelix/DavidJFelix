import {testRule} from '../test-rule.ts'
import {noRedundantUseStrict} from './no-redundant-use-strict.ts'

testRule({
  name: 'no-redundant-use-strict',
  rule: noRedundantUseStrict,
  filename: 'file.cjs',
  valid: [
    "'use strict'; module.exports = 1",
    "function f() { 'use strict' } function g() { 'use strict' }",
    "const f = () => { 'use strict' }",
    "function f() { const a = 1; 'use strict' }",
    {code: "'use client'; export const a = 1", filename: 'file.js'},
  ],
  invalid: [
    {code: "'use strict'; export const a = 1", filename: 'file.js'},
    {code: "'use strict'; const a = 1", filename: 'file.ts'},
    {code: "export function f() { 'use strict' }", filename: 'file.mjs'},
    "'use strict'; 'use strict'",
    "'use strict'; function f() { 'use strict' }",
    "function f() { 'use strict'; 'use strict' }",
    "function f() { 'use strict'; function g() { 'use strict' } }",
    "class A { f() { 'use strict' } }",
    "class A { a = () => { 'use strict' } }",
  ],
})
