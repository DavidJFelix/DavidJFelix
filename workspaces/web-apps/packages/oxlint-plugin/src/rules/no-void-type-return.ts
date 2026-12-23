import type {ESTree, Rule} from '@oxlint/plugins'

function returnsVoid(node: ESTree.Node): boolean {
  const {parent} = node
  if (!parent) {
    return false
  }
  switch (parent.type) {
    case 'ArrowFunctionExpression':
    case 'FunctionDeclaration':
    case 'FunctionExpression':
      return parent.returnType?.typeAnnotation.type === 'TSVoidKeyword'
    default:
      return returnsVoid(parent)
  }
}

export const noVoidTypeReturn = {
  meta: {
    type: 'problem',
    docs: {description: 'Disallow a returned value in a function with the return type `void`.'},
  },
  create(context) {
    return {
      ReturnStatement(node) {
        const {argument} = node
        const isVoidExpression =
          argument?.type === 'UnaryExpression' && argument.operator === 'void'
        if (argument !== null && !isVoidExpression && returnsVoid(node)) {
          context.report({
            node,
            message: 'The return type is `void`. Remove the value, or change the return type.',
          })
        }
      },
    }
  },
} satisfies Rule
