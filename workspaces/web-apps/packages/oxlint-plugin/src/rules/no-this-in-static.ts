import type {ESTree, Rule} from '@oxlint/plugins'

function isInStaticContext(node: ESTree.Node): boolean {
  const {parent} = node
  if (!parent) {
    return false
  }
  switch (parent.type) {
    case 'FunctionDeclaration':
      return false
    case 'StaticBlock':
      return true
    case 'PropertyDefinition':
    case 'AccessorProperty':
      return node === parent.key && isInStaticContext(parent.parent)
    case 'FunctionExpression':
      return parent.parent.type === 'MethodDefinition' && parent.parent.static
    default:
      return isInStaticContext(parent)
  }
}

export const noThisInStatic = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Disallow `this` and `super` in static methods and static blocks.'},
  },
  create(context) {
    function check(node: ESTree.ThisExpression | ESTree.Super) {
      if (isInStaticContext(node)) {
        context.report({
          node,
          message: 'In a static context, this value is a class. Use the name of the class.',
        })
      }
    }
    return {ThisExpression: check, Super: check}
  },
} satisfies Rule
