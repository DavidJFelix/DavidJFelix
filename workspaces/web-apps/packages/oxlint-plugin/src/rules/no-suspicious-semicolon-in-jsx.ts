import type {Rule} from '@oxlint/plugins'

export const noSuspiciousSemicolonInJsx = {
  meta: {
    type: 'problem',
    docs: {description: 'Disallow a semicolon at the end of a line, directly after a JSX tag.'},
  },
  create(context) {
    return {
      JSXText(node) {
        if (/^;\r?\n/u.test(context.sourceCode.getText(node))) {
          context.report({
            node,
            message: 'The page shows this semicolon as text. Remove it, or put it on its own line.',
          })
        }
      },
    }
  },
} satisfies Rule
