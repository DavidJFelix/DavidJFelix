import type {SyntaxNode} from '@lezer/common'
import {parser} from '@lezer/rust'

import type {ExportRule, ResolveSymbolNameParams, SymbolSpec} from '../code-symbol'
import {anonymousScopeProp, exportRuleProp, symbolProp} from '../code-symbol'
import {wrapperChildren} from './wrapper-children'

const ITEM_SPECS: Record<string, SymbolSpec> = {
  StructItem: {kind: 'struct', name: ['TypeIdentifier'], container: true},
  EnumItem: {kind: 'enum', name: ['TypeIdentifier'], container: true},
  TraitItem: {kind: 'trait', name: ['TypeIdentifier'], container: true},
  ImplItem: {kind: 'impl', resolveName: resolveImplName, container: true},
  FunctionItem: {kind: 'function', name: ['BoundIdentifier'], container: true},
  ModItem: {kind: 'module', name: ['BoundIdentifier'], container: true},
  TypeItem: {kind: 'type', name: ['TypeIdentifier']},
  MacroDefinition: {kind: 'macro', name: ['Identifier']},
  ConstItem: {kind: 'constant', name: ['BoundIdentifier'], scope: 'top-level'},
  StaticItem: {kind: 'constant', name: ['BoundIdentifier'], scope: 'top-level'},
}

// Every item can carry attributes (`#[derive(...)]`, `#[inline]`).
const attributes = wrapperChildren({wrapper: 'AttributeItem', type: 'Attribute'})
const SPECS: Record<string, SymbolSpec> = Object.fromEntries(
  Object.entries(ITEM_SPECS).map(([type, spec]) => [type, {...spec, leading: attributes}]),
)

// Nodes that wrap the type name: `Stack<T>`, `&Widget`, `*const Widget`, `fmt::Debug`.
const WRAPPER_TYPES = new Set([
  'GenericType',
  'ReferenceType',
  'PointerType',
  'ScopedTypeIdentifier',
])

// `impl Widget` has one type; `impl Draw for Widget` has two, and the type after
// `for` is the implementing type -- the name a reader looks for. A type that is
// not a named type (`impl Draw for [u8]`) gives no name.
function resolveImplName({node, source}: ResolveSymbolNameParams): string | undefined {
  return typeName({type: node.getChild('Type', 'for') ?? node.getChild('Type'), source})
}

interface TypeNameParams {
  type: SyntaxNode | null
  source: string
}

function typeName({type, source}: TypeNameParams): string | undefined {
  let target = type
  while (target !== null && WRAPPER_TYPES.has(target.type.name)) {
    target = target.getChild('TypeIdentifier') ?? target.getChild('Type')
  }
  return target?.type.name === 'TypeIdentifier' ? source.slice(target.from, target.to) : undefined
}

const TYPE_ITEMS = new Set(['StructItem', 'EnumItem', 'UnionItem', 'TypeItem', 'TraitItem'])

// Maps each type or trait that the file declares, at the top level or in a
// module, to true when it has `pub`.
function collectTypeVisibility({
  node: top,
  source,
}: ResolveSymbolNameParams): ReadonlyMap<string, boolean> {
  const visibility = new Map<string, boolean>()
  const visit = (list: SyntaxNode): void => {
    for (let child = list.firstChild; child !== null; child = child.nextSibling) {
      const item = child.type.name === 'AttributeItem' ? (child.lastChild ?? child) : child
      const body = item.type.name === 'ModItem' ? item.getChild('DeclarationList') : null
      if (body !== null) {
        visit(body)
      }
      const name = TYPE_ITEMS.has(item.type.name) ? item.getChild('TypeIdentifier') : null
      if (name !== null) {
        visibility.set(
          typeKey({listStart: list.from, name: source.slice(name.from, name.to)}),
          hasPub(item),
        )
      }
    }
  }
  visit(top)
  return visibility
}

interface TypeKeyParams {
  listStart: number
  name: string
}

// Two modules of one file can each declare a type of the same name, so the
// key holds the start of the item list that declares the type.
function typeKey({listStart, name}: TypeKeyParams): string {
  return `${listStart}:${name}`
}

// The file, the module body, or the impl or trait body that holds an item.
function itemList(node: SyntaxNode): SyntaxNode | null {
  return node.parent?.type.name === 'AttributeItem' ? node.parent.parent : node.parent
}

// `pub` of any form but `pub(self)`, which is the same as no `pub`.
function hasPub(node: SyntaxNode): boolean {
  const visibility = node.getChild('Vis')
  return visibility !== null && visibility.getChild('self') === null
}

// A `macro_rules!` macro has no `pub`: `#[macro_export]` makes it visible to
// other files.
function hasMacroExport({node, source}: ResolveSymbolNameParams): boolean {
  return attributes({node, source}).some((attribute) => {
    const path = attribute.getChild('MetaItem')?.firstChild
    return path?.type.name === 'Identifier' && source.slice(path.from, path.to) === 'macro_export'
  })
}

// Code in another file can name an item with `pub`, but not an item in a
// function body. An impl block has no visibility of its own: it is exported
// unless its module declares its type or its trait without `pub`. The items
// of a trait or of a trait impl have no `pub`, so they follow the trait or the
// impl.
function createExportRule(file: ResolveSymbolNameParams): ExportRule {
  const typeVisibility = collectTypeVisibility(file)
  return ({node, source, enclosingKind}) => {
    if (enclosingKind === 'function') {
      return false
    }
    if (node.type.name === 'ImplItem') {
      const listStart = itemList(node)?.from ?? 0
      const names = [
        resolveImplName({node, source}),
        typeName({type: node.getChild('Type', null, 'for'), source}),
      ]
      return names.every(
        (name) => name === undefined || typeVisibility.get(typeKey({listStart, name})) !== false,
      )
    }
    if (enclosingKind === 'trait' || isInTraitImpl(node)) {
      return true
    }
    return hasPub(node) || hasMacroExport({node, source})
  }
}

function isInTraitImpl(node: SyntaxNode): boolean {
  const impl = itemList(node)?.parent
  return impl?.type.name === 'ImplItem' && impl.getChild('for') !== null
}

export const rustParser = parser.configure({
  props: [
    symbolProp.add(SPECS),
    anonymousScopeProp.add({ClosureExpression: true}),
    exportRuleProp.add({SourceFile: createExportRule}),
  ],
})
