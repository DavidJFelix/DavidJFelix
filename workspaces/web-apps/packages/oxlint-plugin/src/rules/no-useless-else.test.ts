import {testRule} from '../test-rule.ts'
import {noUselessElse} from './no-useless-else.ts'

testRule({
  name: 'no-useless-else',
  rule: noUselessElse,
  filename: 'file.ts',
  valid: [
    'if (a) { throw b }',
    'if (a) { b() } else { c() }',
    'if (a) {} else { c() }',
    'if (a) { b() } else { throw c }',
    'if (a) { b() } else if (c) { throw d } else { e() }',
    'if (a) { if (b) { throw c } } else { d() }',
    'function f() { if (a) { return b } else { c() } }',
    'function f() { if (a) return; else c() }',
    'function f() { if (a) { if (b) { return 1 } else { return 2 } } else { c() } }',
  ],
  invalid: [
    'if (a) { if (b) { throw c } else { d() } } else { e() }',
    'if (a) { throw b } else { c() }',
    'if (a) throw b; else c()',
    'if (a) { b(); throw c } else { d() }',
    'if (a) { { throw b } } else { c() }',
    'if (a) { throw b } else if (c) { d() }',
    'if (a) { throw b } else if (c) { throw d } else { e() }',
    'while (a) { if (b) { break } else { c() } }',
    'while (a) { if (b) { continue } else { c() } }',
    'a: if (b) { break a } else { c() }',
    'if (a) if (b) { throw c } else { d() }',
    'function f() { if (a) { if (b) { return 1 } throw c } else { d() } }',
    // The inner `else` is a finding of `no-else-return`.
    'function f() { if (a) { if (b) { return 1 } else { throw c } } else { d() } }',
  ],
})
