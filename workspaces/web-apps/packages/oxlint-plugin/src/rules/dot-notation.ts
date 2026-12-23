import type {Rule} from '@oxlint/plugins'

import {getStaticString} from '../get-static-string.ts'
import {isTemplateFile} from '../template-files.ts'

export const dotNotation = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Require `a.b` and not `a["b"]` in Astro, Svelte, and Vue scripts.'},
  },
  create(context) {
    if (!isTemplateFile(context)) {
      return {}
    }
    return {
      MemberExpression({computed, property}) {
        if (computed && /^[a-z_$][\w$]*$/iu.test(getStaticString(property) ?? '')) {
          context.report({node: property, message: 'Use a dot to read this property.'})
        }
      },
    }
  },
} satisfies Rule
