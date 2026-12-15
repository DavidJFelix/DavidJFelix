import type {SyntaxNode} from '@lezer/common'

import type {CodeSymbol, SymbolChange, SymbolSpan} from './code-symbol'

// A declaration ends at the body of its symbol, and a deep name search does
// not look inside a body.
export const BODY_NODE_TYPES: ReadonlySet<string> = new Set([
  'Block',
  'Body',
  'ClassBody',
  'CompoundStatement',
  'ConstructorBody',
  'DeclarationList',
  'EnumBody',
  'FieldDeclarationList',
  'InterfaceBody',
])

// Room for a long parameter list with types and decorators. A longer text gets
// no declaration, because a cut text can compare as equal when the
// declarations differ.
export const MAX_DECLARATION_CHARACTERS = 500

const TRAILING_SEMICOLON_OR_WHITE_SPACE = /[\s;]/u

// A line break after `(` must not make the declaration differ.
const SPACE_INSIDE_BRACKET = /([([{]) | ([)\]}])/gu

export interface ReadDeclarationParams {
  node: SyntaxNode
  span: SymbolSpan
  source: string
}

// The text from the start of the symbol to the start of its body. The body is
// the body node that ends the symbol, so a block in a default value or in a
// call argument is not the body.
export function readDeclaration({node, span, source}: ReadDeclarationParams): string | undefined {
  const body = findBody({node, end: findEnd({node, source})})
  if (body === undefined) {
    return undefined
  }
  const declaration = source
    .slice(span.from, body.from)
    .replaceAll(/\s+/gu, ' ')
    .replaceAll(SPACE_INSIDE_BRACKET, '$1$2')
    .trim()
  return declaration.length > MAX_DECLARATION_CHARACTERS ? undefined : declaration
}

interface FindEndParams {
  node: SyntaxNode
  source: string
}

// The end of the symbol before trailing white space and `;`, so that
// `const f = () => {};` ends with the block of the arrow function.
function findEnd({node, source}: FindEndParams): number {
  let end = node.to
  while (end > node.from && TRAILING_SEMICOLON_OR_WHITE_SPACE.test(source[end - 1])) {
    end -= 1
  }
  return end
}

interface FindBodyParams {
  node: SyntaxNode
  end: number
}

// Goes down through the last child that reaches `end`, until a body node.
function findBody({node, end}: FindBodyParams): SyntaxNode | undefined {
  const child = node.childBefore(end)
  if (child === null || child.to < end) {
    return undefined
  }
  return BODY_NODE_TYPES.has(child.type.name) ? child : findBody({node: child, end})
}

export interface DeclarationsOfParams {
  previous?: CodeSymbol
  candidate?: CodeSymbol
}

export function declarationsOf({
  previous,
  candidate,
}: DeclarationsOfParams): Pick<SymbolChange, 'oldDeclaration' | 'newDeclaration'> {
  return {
    ...(previous?.declaration === undefined ? {} : {oldDeclaration: previous.declaration}),
    ...(candidate?.declaration === undefined ? {} : {newDeclaration: candidate.declaration}),
  }
}
