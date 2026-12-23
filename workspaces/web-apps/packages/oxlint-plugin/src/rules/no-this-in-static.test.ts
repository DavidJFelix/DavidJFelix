import {testRule} from '../test-rule.ts'
import {noThisInStatic} from './no-this-in-static.ts'

testRule({
  name: 'no-this-in-static',
  rule: noThisInStatic,
  filename: 'file.ts',
  valid: [
    'class A { static f() { A.x } }',
    'class A { f() { this.x } }',
    'class A extends B { f() { super.x() } }',
    'class A { static a = this.x }',
    'class A { static accessor a = this.x }',
    'class A extends B { static f = () => super.x }',
    'class A { static f() { return function () { this.x } } }',
    'class A { static { function g() { this.x } } }',
    'class A { static f() { return { g() { return this.x } } } }',
    'class A { static f() { return class { g() { this.x } } } }',
    'class A { static f() { return class { h = this.x } } }',
    'class A { static [this.k] = 1 }',
    'const o = { static() { this.x } }',
    'this.x',
  ],
  invalid: [
    'class A { static f() { this.x } }',
    'class A { static get f() { return this.x } }',
    'class A { static f(a = this.x) { } }',
    'class A { static { this.x } }',
    'class A { static f() { return () => this.x } }',
    'class A extends B { static f() { super.x() } }',
    'const B = class { static f() { this.x } }',
    'class A { static f() { class C { static [this.k]() {} } } }',
    'class A { static f() { class C { [this.k] = 1 } } }',
  ],
})
