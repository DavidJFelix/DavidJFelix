import type {ESTree, Rule} from '@oxlint/plugins'

type JumpType = 'BreakStatement' | 'ContinueStatement' | 'ReturnStatement' | 'ThrowStatement'

interface EndsWithParams {
  node: ESTree.Statement | null | undefined
  jumps: JumpType[]
}

function endsWith({node, jumps}: EndsWithParams): boolean {
  switch (node?.type) {
    case 'BlockStatement':
      return endsWith({node: node.body.at(-1), jumps})
    case 'IfStatement':
      return endsWith({node: node.consequent, jumps}) && endsWith({node: node.alternate, jumps})
    default:
      return jumps.some((jump) => jump === node?.type)
  }
}

export const noUselessElse = {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Disallow `else` after a branch that ends with `throw`, `break`, or `continue`.',
    },
  },
  create(context) {
    return {
      IfStatement(node) {
        const {consequent, alternate, parent} = node
        const isElseIf = parent.type === 'IfStatement' && parent.alternate === node
        if (
          alternate &&
          !isElseIf &&
          endsWith({
            node: consequent,
            jumps: ['BreakStatement', 'ContinueStatement', 'ReturnStatement', 'ThrowStatement'],
          }) &&
          // `no-else-return` reports these.
          !endsWith({node: consequent, jumps: ['ReturnStatement']})
        ) {
          context.report({
            node: alternate,
            message: 'The branch before this `else` never continues past it. Remove the `else`.',
          })
        }
      },
    }
  },
} satisfies Rule
