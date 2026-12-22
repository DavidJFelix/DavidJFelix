import type {Rule} from '@oxlint/plugins'

export const noDynamicNamespaceImportAccess = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Disallow computed access to the members of a namespace import.'},
  },
  create(context) {
    return {
      ImportNamespaceSpecifier(node) {
        const references = context.sourceCode
          .getDeclaredVariables(node)
          .flatMap((variable) => variable.references)
        for (const {identifier} of references) {
          const {parent} = identifier
          if (
            parent?.type === 'MemberExpression' &&
            parent.computed &&
            parent.object === identifier
          ) {
            context.report({
              node: parent,
              message:
                'The bundler must keep the full module for this access. Use a named import or a static member.',
            })
          }
        }
      },
    }
  },
} satisfies Rule
