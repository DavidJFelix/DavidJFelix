import type {ESTree, Rule} from '@oxlint/plugins'

function isStatement(node: ESTree.AssignmentExpression) {
  const parent = node.parent.type === 'SequenceExpression' ? node.parent.parent : node.parent
  return parent.type === 'ExpressionStatement' || parent.type === 'ForStatement'
}

// `no-multi-assign` reports these assignments.
function isMultiAssign(node: ESTree.AssignmentExpression) {
  const {parent} = node
  return (
    parent.type === 'AssignmentExpression' ||
    parent.type === 'VariableDeclarator' ||
    (parent.type === 'PropertyDefinition' && parent.value === node)
  )
}

// `no-cond-assign` and `no-return-assign` report these assignments.
function isInTestOrReturn(node: ESTree.Node): boolean {
  const {parent} = node
  if (!parent || parent.type === 'ClassBody') {
    return false
  }
  if ('test' in parent && parent.test === node && parent.type !== 'SwitchCase') {
    return true
  }
  if (parent.type === 'ReturnStatement') {
    return true
  }
  if (parent.type === 'ArrowFunctionExpression') {
    return parent.body === node
  }
  return !parent.type.endsWith('Statement') && isInTestOrReturn(parent)
}

export const noAssignInExpressions = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow an assignment inside an expression where no built-in rule reports it.',
    },
  },
  create(context) {
    return {
      AssignmentExpression(node) {
        if (!isStatement(node) && !isMultiAssign(node) && !isInTestOrReturn(node)) {
          context.report({
            node,
            message:
              'This assignment is easy to miss, or a typing error. Use a separate statement.',
          })
        }
      },
    }
  },
} satisfies Rule
