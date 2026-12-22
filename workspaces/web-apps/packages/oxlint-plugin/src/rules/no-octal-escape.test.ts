import {testRule} from '../test-rule.ts'
import {noOctalEscape} from './no-octal-escape.ts'

testRule({
  name: 'no-octal-escape',
  rule: noOctalEscape,
  filename: 'file.cjs',
  valid: ["x = '\\0'", "x = '\\x41'", "x = '\\\\251'", "x = '\\8'", 'x = /(a)\\1/', "x = '251'"],
  invalid: [
    "x = '\\251'",
    "x = '\\1'",
    "x = '\\00'",
    "x = '\\\\\\1'",
    {code: "x = 'a\\251'", filename: 'file.js'},
  ],
})
