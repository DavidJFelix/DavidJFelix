import {testRule} from '../test-rule.ts'
import {noUselessContinue} from './no-useless-continue.ts'

testRule({
  name: 'no-useless-continue',
  rule: noUselessContinue,
  filename: 'file.ts',
  valid: [
    'for (;;) { if (a) { continue } b() }',
    'for (;;) { continue; function f() {} }',
    'for (;;) { try { a() } finally { continue } }',
    'for (;;) { switch (a) { case 1: continue; default: b() } }',
    'x: for (;;) { for (;;) { continue x } }',
    'x: for (;;) { y: for (;;) { continue x } }',
    'x: for (;;) { for (;;) { if (a) { continue x } } b() }',
  ],
  invalid: [
    'for (;;) { continue }',
    'for (;;) continue',
    'while (a) { continue }',
    'do { continue } while (a)',
    'for (const a of b) { if (a) { c(); continue } }',
    'for (const a in b) { if (a) { c(); continue } }',
    'for (;;) { if (a) { continue } else b() }',
    'for (;;) { if (a) continue }',
    'for (;;) { { continue } }',
    'for (;;) { try { continue } catch {} }',
    'for (;;) { try { a() } catch { continue } }',
    'x: for (;;) { for (;;) { } continue x }',
    'x: y: for (;;) { continue x }',
    'x: for (;;) { y: for (;;) { continue } }',
    'for (;;) { x: { continue } }',
  ],
})
