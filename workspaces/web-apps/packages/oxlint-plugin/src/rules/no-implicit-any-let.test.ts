import {testRule} from '../test-rule.ts'
import {noImplicitAnyLet} from './no-implicit-any-let.ts'

testRule({
  name: 'no-implicit-any-let',
  rule: noImplicitAnyLet,
  filename: 'file.ts',
  valid: [
    'let a: number',
    'let a = 1',
    'let a = undefined',
    'let a!: number',
    'for (let i in a) {}',
    'for (let i of a) {}',
    'const {a} = b',
    {code: 'let a', filename: 'file.js'},
    {code: 'let a', filename: 'file.jsx'},
    {code: 'declare let a', filename: 'file.d.ts'},
  ],
  invalid: [
    'let a',
    'var a',
    'let a, b = 1',
    'for (let a;;) {}',
    'export let a',
    'for (const i of b) { let a }',
    {code: 'let a', filename: 'file.tsx'},
    {code: 'let a', filename: 'file.mts'},
  ],
})
