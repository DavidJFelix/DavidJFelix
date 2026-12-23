import type {Definition, ESTree, Rule} from '@oxlint/plugins'

import {isTemplateFile} from '../template-files.ts'

function isTypeDefinition({node, parent}: Definition) {
  return (
    node.type === 'TSInterfaceDeclaration' ||
    node.type === 'TSTypeAliasDeclaration' ||
    (node.type === 'ImportSpecifier' && node.importKind === 'type') ||
    (parent?.type === 'ImportDeclaration' && parent.importKind === 'type')
  )
}

export const consistentTypeExports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Require `export type` where `typescript/consistent-type-exports` does not report it.',
    },
  },
  create(context) {
    const mustFindTypes = isTemplateFile(context)

    function isLocalType({local}: ESTree.ExportSpecifier) {
      const definitions = context.sourceCode.scopeManager.scopes
        .filter(({type}) => type === 'module')
        .flatMap(({set}) => set.get(context.sourceCode.getText(local))?.defs ?? [])
      return definitions.length > 0 && definitions.every(isTypeDefinition)
    }

    return {
      ExportNamedDeclaration(node) {
        const {exportKind, specifiers, source} = node
        if (exportKind === 'type' || specifiers.length === 0) {
          return
        }
        const isAllInlineTypes = specifiers.every((specifier) => specifier.exportKind === 'type')
        const hasUnmarkedType =
          mustFindTypes &&
          source === null &&
          specifiers.some((specifier) => specifier.exportKind !== 'type' && isLocalType(specifier))
        if (isAllInlineTypes || hasUnmarkedType) {
          context.report({node, message: 'Use `export type` for the types.'})
        }
      },
    }
  },
} satisfies Rule
