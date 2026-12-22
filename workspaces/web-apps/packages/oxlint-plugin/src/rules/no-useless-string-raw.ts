import type {Rule} from '@oxlint/plugins'

export const noUselessStringRaw = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Disallow `String.raw` on a template without a backslash.'},
  },
  create(context) {
    return {
      TaggedTemplateExpression({tag, quasi}) {
        if (
          context.sourceCode.getText(tag) === 'String.raw' &&
          !quasi.quasis.some(({value}) => value.raw.includes('\\'))
        ) {
          context.report({
            node: tag,
            message: 'The template has no backslash. Remove `String.raw`.',
          })
        }
      },
    }
  },
} satisfies Rule
