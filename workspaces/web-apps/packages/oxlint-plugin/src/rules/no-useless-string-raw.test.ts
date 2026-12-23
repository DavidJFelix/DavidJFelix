import {testRule} from '../test-rule.ts'
import {noUselessStringRaw} from './no-useless-string-raw.ts'

testRule({
  name: 'no-useless-string-raw',
  rule: noUselessStringRaw,
  filename: 'file.ts',
  valid: ['String.raw`a\\n`', `String.raw\`\${a}\\\\d\${b}\``, 'foo.raw`a`', 'raw`a`', '`a`'],
  invalid: [
    'String.raw`a`',
    'String.raw``',
    `String.raw\`a \${v}\``,
    `String.raw\`a\${'\\\\n'}b\``,
  ],
})
