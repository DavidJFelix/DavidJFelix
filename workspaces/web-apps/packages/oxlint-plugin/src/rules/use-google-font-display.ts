import type {Rule} from '@oxlint/plugins'

import {getAttribute, getStaticValue, isNamed} from '../jsx-elements.ts'

const BLOCKING_DISPLAYS = new Set([null, 'auto', 'block', 'fallback'])

export const useGoogleFontDisplay = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Require a `display` parameter that shows text while a Google Font loads.'},
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        const href = getStaticValue(getAttribute({element: node, name: 'href'}))
        if (
          isNamed({element: node, name: 'link'}) &&
          typeof href === 'string' &&
          href.startsWith('https://fonts.googleapis.com/css') &&
          BLOCKING_DISPLAYS.has(new URL(href.replaceAll('&amp;', '&')).searchParams.get('display'))
        ) {
          context.report({
            node,
            message:
              'The browser can hide the text while this font loads. Set the `display` parameter to `optional` or `swap`.',
          })
        }
      },
    }
  },
} satisfies Rule
