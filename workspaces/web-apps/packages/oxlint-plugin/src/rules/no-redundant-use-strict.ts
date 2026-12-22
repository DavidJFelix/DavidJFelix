import type {ESTree, Rule} from '@oxlint/plugins'

function isUseStrict(node: ESTree.Node) {
  return node.type === 'ExpressionStatement' && node.directive === 'use strict'
}

function isAlreadyStrict(node: ESTree.Node): boolean {
  const {parent} = node
  if (!parent) {
    return false
  }
  if (parent.type === 'ClassBody') {
    return true
  }
  const isBody = parent.type === 'BlockStatement' || parent.type === 'Program'
  const firstUseStrict = isBody ? parent.body.find(isUseStrict) : undefined
  return (firstUseStrict !== undefined && firstUseStrict !== node) || isAlreadyStrict(parent)
}

export const noRedundantUseStrict = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Disallow `"use strict"` in code that is already strict.'},
  },
  create(context) {
    const isCommonJs = context.sourceCode.ast.sourceType === 'commonjs'
    return {
      ExpressionStatement(node) {
        if (isUseStrict(node) && (!isCommonJs || isAlreadyStrict(node))) {
          context.report({
            node,
            message: 'This code is already strict. Remove the directive.',
          })
        }
      },
    }
  },
} satisfies Rule
