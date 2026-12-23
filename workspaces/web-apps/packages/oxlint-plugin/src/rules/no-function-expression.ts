import type {ESTree, Rule} from '@oxlint/plugins'

// `prefer-arrow-callback` reports these functions.
function isCallback(node: Exclude<ESTree.Node, ESTree.Program>): boolean {
  const {parent} = node
  switch (parent.type) {
    case 'ChainExpression':
    case 'ConditionalExpression':
    case 'LogicalExpression':
      return isCallback(parent)
    case 'SequenceExpression':
      return parent.expressions.at(-1) === node && isCallback(parent)
    case 'CallExpression':
    case 'NewExpression':
      return parent.callee !== node
    case 'MemberExpression':
      return (
        parent.property.type === 'Identifier' &&
        parent.property.name === 'bind' &&
        parent.parent.type === 'CallExpression' &&
        isCallback(parent.parent)
      )
    default:
      return false
  }
}

// `new` and `extends` throw an error on an arrow function.
function isConstructor(node: Exclude<ESTree.Node, ESTree.Program>): boolean {
  const {parent} = node
  switch (parent.type) {
    case 'ConditionalExpression':
    case 'LogicalExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
      return isConstructor(parent)
    case 'SequenceExpression':
      return parent.expressions.at(-1) === node && isConstructor(parent)
    case 'NewExpression':
      return parent.callee === node
    case 'ClassDeclaration':
    case 'ClassExpression':
      return parent.superClass === node
    default:
      return false
  }
}

function canBeArrow(node: ESTree.Function) {
  const {id, generator, parent} = node
  return (
    !id &&
    !generator &&
    parent.type !== 'MethodDefinition' &&
    parent.type !== 'TSAbstractMethodDefinition' &&
    !(parent.type === 'Property' && (parent.method || parent.kind !== 'init')) &&
    !isConstructor(node)
  )
}

function hasThisParameter({params: [first]}: ESTree.Function) {
  return first?.type === 'Identifier' && first.name === 'this'
}

export const noFunctionExpression = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Require an arrow function where a function expression can be one and is not a callback.',
    },
  },
  create(context) {
    const ownContextStack: {isUsed: boolean}[] = []

    function enter() {
      ownContextStack.push({isUsed: false})
    }
    function readsArguments(node: ESTree.Function) {
      const variable = context.sourceCode.getScope(node).set.get('arguments')
      return variable !== undefined && variable.references.length > 0
    }
    function markUsed() {
      const current = ownContextStack.at(-1)
      if (current) {
        current.isUsed = true
      }
    }

    return {
      FunctionDeclaration: enter,
      FunctionExpression: enter,
      'FunctionDeclaration:exit'() {
        ownContextStack.pop()
      },
      'FunctionExpression:exit'(node) {
        const isContextUsed =
          ownContextStack.pop()?.isUsed || hasThisParameter(node) || readsArguments(node)
        if (!isContextUsed && canBeArrow(node) && !isCallback(node)) {
          context.report({
            node,
            message: 'This function does not use its own `this`. Use an arrow function.',
          })
        }
      },
      ThisExpression: markUsed,
      Super: markUsed,
      MetaProperty: markUsed,
    }
  },
} satisfies Rule
