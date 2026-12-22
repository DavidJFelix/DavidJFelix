import {testRule} from '../test-rule.ts'
import {noSuspiciousSemicolonInJsx} from './no-suspicious-semicolon-in-jsx.ts'

testRule({
  name: 'no-suspicious-semicolon-in-jsx',
  rule: noSuspiciousSemicolonInJsx,
  filename: 'file.jsx',
  valid: [
    'a = <div>\n<b />\n;\n</div>',
    'a = <div><b>;</b></div>',
    'a = <div><b />; text</div>',
    'a = <div>text;\n</div>',
    'a = <div><b />&#59;\n</div>',
  ],
  invalid: [
    'a = <div><b />;\n</div>',
    'a = <div><b />;\r\n</div>',
    'a = <div><b></b>;\n</div>',
    'a = <><b />;\n</>',
    'a = <div>{x};\n</div>',
    'a = <div>;\n</div>',
  ],
})
