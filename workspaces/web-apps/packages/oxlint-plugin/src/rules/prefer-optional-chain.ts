import type {ESTree, Rule} from '@oxlint/plugins'

import {isTemplateFile} from '../template-files.ts'

interface OperandParams {
  node: ESTree.Node
  operator: ESTree.LogicalOperator
}

function isUndefined(node: ESTree.Node) {
  return node.type === 'Identifier' && node.name === 'undefined'
}

function isNullish(node: ESTree.Node) {
  return (node.type === 'Literal' && node.value === null) || isUndefined(node)
}

const message = 'Use an optional chain (`?.`).'

function isObjectOrEmpty(node: ESTree.Expression) {
  return (
    node.type === 'LogicalExpression' &&
    node.operator !== '&&' &&
    node.right.type === 'ObjectExpression' &&
    node.right.properties.length === 0
  )
}

function getChecked({node, operator}: OperandParams) {
  if (operator === '||') {
    return node.type === 'UnaryExpression' && node.operator === '!' ? node.argument : undefined
  }
  // `a !== null` lets `undefined` through, so `?.` can change the result.
  return node.type === 'BinaryExpression' && node.operator === '!=' && isNullish(node.right)
    ? node.left
    : node
}

function getRead({node, operator}: OperandParams) {
  return operator === '&&' &&
    node.type === 'BinaryExpression' &&
    node.operator === '!==' &&
    isUndefined(node.right)
    ? node.left
    : getChecked({node, operator})
}

function getCompared({node, operator}: OperandParams) {
  if (node.type === 'BinaryExpression') {
    return node.operator === (operator === '||' ? '===' : '!==') ? node.left : undefined
  }
  return operator === '||' ? node : undefined
}

function getLeftChain({left, operator}: ESTree.LogicalExpression) {
  return left.type === 'LogicalExpression' && left.operator === operator ? left : undefined
}

function getLastChecked(node: ESTree.LogicalExpression) {
  return getChecked({node: getLeftChain(node)?.right ?? node.left, operator: node.operator})
}

function getInner(node: ESTree.Node): ESTree.Node | undefined {
  switch (node.type) {
    case 'ChainExpression':
    case 'TSNonNullExpression':
      return node.expression
    case 'MemberExpression':
      return node.object
    case 'CallExpression':
      return node.callee
    default:
      return undefined
  }
}

export const preferOptionalChain = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Require an optional chain where `typescript/prefer-optional-chain` does not report it.',
    },
  },
  create(context) {
    const isTemplate = isTemplateFile(context)

    function getChainText(node: ESTree.Node) {
      return context.sourceCode
        .getText(node)
        .replaceAll(/\?\.(?=[[(])/gu, '')
        .replaceAll('?.', '.')
    }

    function reads({node, start}: {node: ESTree.Node | undefined; start: string}): boolean {
      return (
        node !== undefined && (getChainText(node) === start || reads({node: getInner(node), start}))
      )
    }

    function isLink(node: ESTree.LogicalExpression) {
      const checked = getLastChecked(node)
      const next = getRead({node: node.right, operator: node.operator})
      return (
        checked !== undefined &&
        next !== undefined &&
        reads({node: getInner(next), start: getChainText(checked)})
      )
    }

    // The built-in rule does not report a check that has `?.`, such as `a?.b && a?.b.c`.
    function isLinkAfterOptionalChain(node: ESTree.LogicalExpression) {
      const {left} = node
      return context.sourceCode.getText(getLeftChain(node)?.right ?? left).includes('?.')
    }

    // The built-in rule does not report `!a || !a.b` if `a.b.c` comes after it.
    function isReadAfterLink(node: ESTree.LogicalExpression) {
      const leftChain = getLeftChain(node)
      const checked = getLastChecked(node)
      return (
        leftChain !== undefined &&
        checked !== undefined &&
        isLink(leftChain) &&
        reads({
          node: getCompared({node: node.right, operator: node.operator}),
          start: getChainText(checked),
        })
      )
    }

    return {
      LogicalExpression(node) {
        if (node.operator === '??') {
          return
        }
        const leftChain = getLeftChain(node)
        const isFirstLink = isLink(node) && !(leftChain && isLink(leftChain))
        if (
          (isFirstLink && (isTemplate || isLinkAfterOptionalChain(node))) ||
          (!isTemplate && isReadAfterLink(node))
        ) {
          context.report({node, message})
        }
      },
      MemberExpression(node) {
        if (isTemplate && isObjectOrEmpty(node.object)) {
          context.report({node, message})
        }
      },
    }
  },
} satisfies Rule
