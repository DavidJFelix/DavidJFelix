import type {ESTree, Rule} from '@oxlint/plugins'

const TEST_FUNCTIONS = new Set(['describe', 'it', 'test'])

function getRootName(node: ESTree.Node): string | undefined {
  switch (node.type) {
    case 'Identifier':
      return node.name
    case 'MemberExpression':
      return getRootName(node.object)
    case 'CallExpression':
      return getRootName(node.callee)
    case 'TaggedTemplateExpression':
      return getRootName(node.tag)
    default:
      return undefined
  }
}

function isTestCall(node: ESTree.Node) {
  return (
    node.type === 'CallExpression' &&
    TEST_FUNCTIONS.has(getRootName(node.callee) ?? '') &&
    node.arguments.length > 1 &&
    node.arguments.some(
      ({type}) => type === 'ArrowFunctionExpression' || type === 'FunctionExpression',
    )
  )
}

function isModuleExports(node: ESTree.Node): boolean {
  return (
    node.type === 'MemberExpression' &&
    ((node.object.type === 'Identifier' &&
      node.object.name === 'module' &&
      node.property.type === 'Identifier' &&
      node.property.name === 'exports') ||
      isModuleExports(node.object))
  )
}

export const noExportsInTest = {
  meta: {
    type: 'problem',
    docs: {description: 'Disallow exports in a file with tests.'},
  },
  create(context) {
    // An import does not run a test call that is inside a function.
    const hasTests = context.sourceCode.ast.body.some(
      (node) => node.type === 'ExpressionStatement' && isTestCall(node.expression),
    )
    if (!hasTests) {
      return {}
    }
    function report(node: ESTree.Node) {
      context.report({
        node,
        message: 'An import of this file runs its tests again. Move the export to another file.',
      })
    }
    return {
      ExportAllDeclaration: report,
      ExportDefaultDeclaration: report,
      ExportNamedDeclaration: report,
      TSExportAssignment: report,
      AssignmentExpression(node) {
        if (isModuleExports(node.left)) {
          report(node)
        }
      },
    }
  },
} satisfies Rule
