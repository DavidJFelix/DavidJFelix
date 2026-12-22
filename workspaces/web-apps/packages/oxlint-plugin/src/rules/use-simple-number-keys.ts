import type {Rule} from '@oxlint/plugins'

const NOT_SIMPLE = /^0[0-7box]|_|n$/iu

export const useSimpleNumberKeys = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Require number keys of object literals in base 10 without separators.'},
  },
  create(context) {
    return {
      Property({key, computed, parent}) {
        if (
          parent.type === 'ObjectExpression' &&
          !computed &&
          key.type === 'Literal' &&
          typeof key.value !== 'string' &&
          NOT_SIMPLE.test(context.sourceCode.getText(key))
        ) {
          context.report({
            node: key,
            message:
              'Write the key as a base 10 number, without `_` and without the `n` of a BigInt.',
          })
        }
      },
    }
  },
} satisfies Rule
