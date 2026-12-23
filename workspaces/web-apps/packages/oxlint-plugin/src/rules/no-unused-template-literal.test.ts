import {testRule} from '../test-rule.ts'
import {noUnusedTemplateLiteral} from './no-unused-template-literal.ts'

testRule({
  name: 'no-unused-template-literal',
  rule: noUnusedTemplateLiteral,
  filename: 'file.tsx',
  valid: [
    `'a'`,
    `\`a\${b}\``,
    `\`\${b}\``,
    `\`a'b\``,
    `\`a"b\``,
    '`a\nb`',
    '`a\\\nb`',
    `\`a\\\${b}\``,
    '`a$\\{b}`',
    'tag`a`',
    'String.raw`a`',
    'type A = `a`',
  ],
  invalid: [
    '`a`',
    '``',
    '`a\\nb`',
    '`a\\`b`',
    'a = {[`b`]: 1}',
    'f(`a`)',
    '<A b={`c`} />',
    'enum A { b = `c` }',
  ],
})
