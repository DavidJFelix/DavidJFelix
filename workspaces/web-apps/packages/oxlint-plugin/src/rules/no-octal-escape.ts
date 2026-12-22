import type {Rule} from '@oxlint/plugins'

const OCTAL_ESCAPE = /(?<!\\)(?:\\\\)*\\(?:[1-7]|0[0-7])/u

export const noOctalEscape = {
  meta: {
    type: 'problem',
    docs: {description: 'Disallow octal escapes in a string.'},
  },
  create(context) {
    return {
      Literal(node) {
        if (typeof node.value === 'string' && OCTAL_ESCAPE.test(context.sourceCode.getText(node))) {
          context.report({
            node,
            message: 'Strict mode does not allow an octal escape. Use `\\x` or `\\u`.',
          })
        }
      },
    }
  },
} satisfies Rule
