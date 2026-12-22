import type {ESTree, Rule} from '@oxlint/plugins'

interface IsLastInLoopParams {
  node: ESTree.Node
  label: string | undefined
}

function hasLabel({node, label}: IsLastInLoopParams): boolean {
  return (
    node.parent?.type === 'LabeledStatement' &&
    (node.parent.label.name === label || hasLabel({node: node.parent, label}))
  )
}

function isLastInLoop({node, label}: IsLastInLoopParams): boolean {
  const {parent} = node
  switch (parent?.type) {
    case 'BlockStatement':
      return parent.body.at(-1) === node && isLastInLoop({node: parent, label})
    case 'TryStatement':
      // A `continue` in `finally` drops the error or the `return` of the `try` block.
      return parent.finalizer !== node && isLastInLoop({node: parent, label})
    case 'CatchClause':
    case 'IfStatement':
    case 'LabeledStatement':
      return isLastInLoop({node: parent, label})
    case 'DoWhileStatement':
    case 'ForInStatement':
    case 'ForOfStatement':
    case 'ForStatement':
    case 'WhileStatement':
      return label === undefined || hasLabel({node: parent, label})
    default:
      return false
  }
}

export const noUselessContinue = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Disallow a `continue` that is the last statement of its loop.'},
  },
  create(context) {
    return {
      ContinueStatement(node) {
        if (isLastInLoop({node, label: node.label?.name})) {
          context.report({
            node,
            message: 'The loop continues here without this `continue`. Remove it.',
          })
        }
      },
    }
  },
} satisfies Rule
