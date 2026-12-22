import type {ESTree, Rule} from '@oxlint/plugins'

import {getStaticString} from '../get-static-string.ts'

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

function isCommonJsExport(node: ESTree.Node): boolean {
  if (node.type !== 'MemberExpression') {
    return false
  }
  const {computed, object, property} = node
  if (object.type !== 'Identifier') {
    return isCommonJsExport(object)
  }
  const name = computed ? getStaticString(property) : property.name
  return object.name === 'exports' || (object.name === 'module' && name === 'exports')
}

export const noExportsInTest = {
  meta: {
    type: 'problem',
    docs: {description: 'Disallow exports in a file with tests.'},
  },
  create(context) {
    // A test call in a helper function does not run on import.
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
        if (isCommonJsExport(node.left)) {
          report(node)
        }
      },
    }
  },
} satisfies Rule
