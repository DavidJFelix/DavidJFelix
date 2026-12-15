import type {SyntaxNode} from '@lezer/common'
import {parser} from '@lezer/go'

import type {
  ExportRuleParams,
  ResolveSymbolNameParams,
  SymbolKind,
  SymbolSpec,
} from '../code-symbol'
import {anonymousScopeProp, exportRuleProp, symbolProp} from '../code-symbol'

// The declaration keyword wraps one or more specs (`var ( a = 1; b = 2 )`), so
// the specs are the symbols -- registering the wrapper would collapse a group
// into a single symbol.
const SPECS: Record<string, SymbolSpec> = {
  FunctionDecl: {kind: 'function', name: ['DefName'], container: true},
  MethodDecl: {
    kind: 'method',
    name: ['FieldName'],
    container: true,
    resolveOwner: resolveReceiverType,
  },
  TypeSpec: {kind: 'type', name: ['DefName'], container: true, resolveKind: resolveTypeKind},
  ConstSpec: {kind: 'constant', name: ['DefName'], scope: 'top-level'},
  VarSpec: {kind: 'variable', name: ['DefName'], scope: 'top-level'},
}

function resolveTypeKind({node}: ResolveSymbolNameParams): SymbolKind {
  for (let child: SyntaxNode | null = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.type.name === 'StructType') {
      return 'struct'
    }
    if (child.type.name === 'InterfaceType') {
      return 'interface'
    }
  }
  return 'type'
}

// Nodes that wrap the receiver type name: `*Widget`, `Stack[T]`.
const RECEIVER_WRAPPERS = new Set(['PointerType', 'ParameterizedType'])

// `func (w *Widget) Render()` belongs to `Widget`.
function resolveReceiverType({node, source}: ResolveSymbolNameParams): string | undefined {
  let current = node.getChild('Parameters')?.getChild('Parameter')?.lastChild ?? null
  while (current !== null && RECEIVER_WRAPPERS.has(current.type.name)) {
    current = current.getChild('TypeName') ?? current.getChild('ParameterizedType')
  }
  return current?.type.name === 'TypeName' ? source.slice(current.from, current.to) : undefined
}

// A package-level name that starts with an upper case letter. A method's name
// is its own name, without the receiver type.
function isExported({name, enclosingKind}: ExportRuleParams): boolean {
  return enclosingKind === undefined && /^\p{Lu}/u.test(name)
}

export const goParser = parser.configure({
  props: [
    symbolProp.add(SPECS),
    anonymousScopeProp.add({FunctionLiteral: true}),
    exportRuleProp.add({SourceFile: () => isExported}),
  ],
})
