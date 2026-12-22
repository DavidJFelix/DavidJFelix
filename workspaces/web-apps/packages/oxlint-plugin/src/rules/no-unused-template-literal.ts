import type {Rule} from '@oxlint/plugins'

export const noUnusedTemplateLiteral = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Disallow a template literal where a string literal is enough.'},
  },
  create(context) {
    return {
      TemplateLiteral(node) {
        if (
          node.expressions.length === 0 &&
          node.parent.type !== 'TaggedTemplateExpression' &&
          node.parent.type !== 'TSLiteralType' &&
          // `no-template-curly-in-string` reports `${` in a string literal.
          !node.quasis.some(({value}) => /['"\r\n]|\$\\?\{/u.test(value.raw))
        ) {
          context.report({
            node,
            message: 'The template has no expression, quote, or line break. Use a string literal.',
          })
        }
      },
    }
  },
} satisfies Rule
