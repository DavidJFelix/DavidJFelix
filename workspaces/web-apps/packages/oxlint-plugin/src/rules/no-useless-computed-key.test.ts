import {testRule} from '../test-rule.ts'
import {noUselessComputedKey} from './no-useless-computed-key.ts'

testRule({
  name: 'no-useless-computed-key',
  rule: noUselessComputedKey,
  filename: 'file.ts',
  valid: [
    'interface A { a: 1; [Symbol.iterator]: 1; [key: string]: 1 }',
    "interface A { 'a-b': 1 }",
    "a = {['b']: 1}",
    `a = {[\`b\${c}\`]: 1}`,
    'a = {[b]: 1}',
    'a = {[`__proto__`]: 1}',
    'class A { [`constructor`]() {} }',
    'enum A { b = 1 }',
  ],
  invalid: [
    "interface A { ['a']: 1 }",
    "interface A { ['a-b']: 1 }",
    'interface A { [`a`]: 1 }',
    'interface A { [1]: 1 }',
    "interface A { ['a'](): void }",
    "type A = { ['a']: 1 }",
    "abstract class A { abstract ['a']: 1 }",
    "abstract class A { abstract ['a'](): void }",
    "enum A { ['b'] = 1 }",
    'a = {[`b`]: 1}',
    'const {[`b`]: c} = a',
    'class A { [`b`] = 1 }',
    'class A { [`b`]() {} }',
  ],
})
