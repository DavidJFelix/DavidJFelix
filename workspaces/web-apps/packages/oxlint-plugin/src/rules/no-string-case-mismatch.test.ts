import {testRule} from '../test-rule.ts'
import {noStringCaseMismatch} from './no-string-case-mismatch.ts'

testRule({
  name: 'no-string-case-mismatch',
  rule: noStringCaseMismatch,
  filename: 'file.ts',
  valid: [
    "s.toUpperCase() === 'ABC'",
    "s.toLowerCase() === 'abc'",
    "s.toUpperCase() === '1'",
    "s.toUpperCase() === '\\n'",
    `s.toLowerCase() === \`Abc\${a}\``,
    "s.toLocaleLowerCase() === 'Abc'",
    "s.toLowerCase(1) === 'Abc'",
    "s.toLowerCase() > 'Abc'",
    "toLowerCase() === 'Abc'",
    "a[toLowerCase]() === 'Abc'",
    "class A { #toLowerCase() {} f(a) { return a.#toLowerCase() === 'Abc' } }",
    "s === 'Abc'",
    "switch (s.toLowerCase()) { case 'abc': break; default: }",
    "switch (s) { case 'Abc': break }",
  ],
  invalid: [
    "s.toUpperCase() === 'Abc'",
    "s.toLowerCase() === 'Abc'",
    "s.toLowerCase() == 'Abc'",
    "'Abc' === s.toLowerCase()",
    "s?.toLowerCase() === 'Abc'",
    "s['toLowerCase']() === 'Abc'",
    's.toLowerCase() === `Abc`',
    "s.trim().toLowerCase() === 'Abc'",
    "s.toUpperCase() === 'ß'",
    "switch (s.toLowerCase()) { case 'Abc': break; case 'd': break }",
  ],
})
