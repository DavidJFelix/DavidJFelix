import type {ESTree} from '@oxlint/plugins'

export function getStaticString(node: ESTree.Node): string | undefined {
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value
  }
  return node.type === 'TemplateLiteral' && node.expressions.length === 0
    ? node.quasis.map(({value}) => value.cooked).join('')
    : undefined
}
