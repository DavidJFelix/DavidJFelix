import type {ESTree, Rule} from '@oxlint/plugins'

const TYPESCRIPT_FILE = /(?<!\.d)\.(?:[cm]?ts|tsx|astro)$/u

function isLoopTarget({parent: declaration}: ESTree.VariableDeclarator) {
  const loop = declaration?.parent
  return (
    (loop?.type === 'ForInStatement' || loop?.type === 'ForOfStatement') &&
    loop.left === declaration
  )
}

export const noImplicitAnyLet = {
  meta: {
    type: 'problem',
    docs: {description: 'Disallow a variable without a type and without a value.'},
  },
  create(context) {
    if (!TYPESCRIPT_FILE.test(context.filename)) {
      return {}
    }
    return {
      VariableDeclarator(node) {
        const {id, init} = node
        if (
          init === null &&
          id.type === 'Identifier' &&
          !id.typeAnnotation &&
          !isLoopTarget(node)
        ) {
          context.report({
            node,
            message: `The type of \`${id.name}\` is \`any\` here. Add a type or a value.`,
          })
        }
      },
    }
  },
} satisfies Rule
