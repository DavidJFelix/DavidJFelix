import type {ESTree, Rule} from '@oxlint/plugins'

import {getStaticString} from '../get-static-string.ts'

const CONVERTERS = new Map([
  ['toLowerCase', (text: string) => text.toLowerCase()],
  ['toUpperCase', (text: string) => text.toUpperCase()],
])

function getMethodName({computed, property}: ESTree.MemberExpression) {
  return computed || property.type !== 'Identifier' ? getStaticString(property) : property.name
}

function getConverter(node: ESTree.Node) {
  const call = node.type === 'ChainExpression' ? node.expression : node
  return call.type === 'CallExpression' &&
    call.arguments.length === 0 &&
    call.callee.type === 'MemberExpression'
    ? CONVERTERS.get(getMethodName(call.callee) ?? '')
    : undefined
}

interface IsMismatchParams {
  converted: ESTree.Node
  literal: ESTree.Node
}

function isMismatch({converted, literal}: IsMismatchParams) {
  const convert = getConverter(converted)
  const text = getStaticString(literal)
  return convert !== undefined && text !== undefined && convert(text) !== text
}

export const noStringCaseMismatch = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a comparison of `toLowerCase()` or `toUpperCase()` with a string in the other case.',
    },
  },
  create(context) {
    const message =
      'This comparison is never true, because the case of the string is different. Change the case.'
    return {
      BinaryExpression({operator, left, right}) {
        if (operator !== '===' && operator !== '==') {
          return
        }
        if (isMismatch({converted: left, literal: right})) {
          context.report({node: right, message})
        }
        if (isMismatch({converted: right, literal: left})) {
          context.report({node: left, message})
        }
      },
      SwitchStatement({discriminant, cases}) {
        for (const {test} of cases) {
          if (test !== null && isMismatch({converted: discriminant, literal: test})) {
            context.report({node: test, message})
          }
        }
      },
    }
  },
} satisfies Rule
