import {testRule} from '../test-rule.ts'
import {noVoidTypeReturn} from './no-void-type-return.ts'

testRule({
  name: 'no-void-type-return',
  rule: noVoidTypeReturn,
  filename: 'file.ts',
  valid: [
    'function f(): void { return }',
    'function f(): void { return void g() }',
    'function f() { return 1 }',
    'function f(): void | string { return 1 }',
    'async function f(): Promise<void> { return 1 }',
    'const f = (): void => g()',
    'function f(): void { const g = () => { return 1 } }',
    'function f(): void { class B { get a() { return 1 } } }',
    {code: 'return 1', filename: 'file.cjs'},
  ],
  invalid: [
    'function f(): void { return undefined }',
    'function f(): void { if (a) { return 1 } }',
    'const f = (): void => { return g() }',
    'const f = function (): void { return 1 }',
    'class A { f(): void { return 1 } }',
    'const o = { f(): void { return 1 } }',
    'export default function (): void { return 1 }',
    'function f() { const g = (): void => { return 1 } }',
  ],
})
