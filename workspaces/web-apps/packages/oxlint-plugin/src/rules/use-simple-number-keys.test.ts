import {testRule} from '../test-rule.ts'
import {useSimpleNumberKeys} from './use-simple-number-keys.ts'

testRule({
  name: 'use-simple-number-keys',
  rule: useSimpleNumberKeys,
  filename: 'file.ts',
  valid: [
    '({0: 1, 122: 1, 1.22: 1, .5: 1, 3.1e12: 1, 1E3: 1})',
    "({'0x1': 1, a_b: 1, n: 1, 'n': 1, '1_0': 1})",
    '({[0x1]: 1, [1n]: 1})',
    '({...a})',
    'class A { 0x1 = 1 }',
    'const {0x1: a} = b',
  ],
  invalid: [
    '({0x1: 1})',
    '({0X1() {}})',
    '({get 0x1() { return 1 }})',
    '({0b1: 1})',
    '({0o1: 1})',
    '({1_0: 1})',
    '({11_1.11: 1})',
    '({1n: 1})',
    {code: '({01: 1})', filename: 'file.cjs'},
  ],
})
