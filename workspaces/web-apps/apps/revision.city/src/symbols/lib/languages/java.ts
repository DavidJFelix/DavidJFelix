import {parser} from '@lezer/java'

import type {ExportRuleParams, SymbolSpec} from '../code-symbol'
import {exportRuleProp, symbolProp} from '../code-symbol'

const SPECS: Record<string, SymbolSpec> = {
  ClassDeclaration: {kind: 'class', name: ['Definition'], container: true},
  InterfaceDeclaration: {kind: 'interface', name: ['Definition'], container: true},
  EnumDeclaration: {kind: 'enum', name: ['Definition'], container: true},
  RecordDeclaration: {kind: 'class', name: ['Definition'], container: true},
  AnnotationTypeDeclaration: {kind: 'interface', name: ['Identifier'], container: true},
  MethodDeclaration: {kind: 'method', name: ['Definition'], container: true},
  ConstructorDeclaration: {kind: 'constructor', name: ['Definition'], container: true},
  CompactConstructorDeclaration: {kind: 'constructor', name: ['Definition'], container: true},
  FieldDeclaration: {kind: 'field', name: ['VariableDeclarator>Definition']},
  ConstantDeclaration: {kind: 'constant', name: ['VariableDeclarator>Definition']},
}

// The class body of `new Runnable() {...}` and of an enum constant declares an
// anonymous class, which code in another file cannot name.
const ANONYMOUS_CLASS_OWNERS = new Set(['ObjectCreationExpression', 'EnumConstant'])

// Code in another file can name a `public` or `protected` symbol. A member of
// an interface is public with no modifier, unless it is `private`. Java does
// not allow either modifier on a local class.
function isExported({node, enclosingKind}: ExportRuleParams): boolean {
  const body = node.parent
  if (body?.type.name === 'ClassBody' && ANONYMOUS_CLASS_OWNERS.has(body.parent?.type.name ?? '')) {
    return false
  }
  const modifiers = node.getChild('Modifiers')
  const hasModifier = (modifier: string): boolean =>
    modifiers !== null && modifiers.getChild(modifier) !== null
  if (hasModifier('private')) {
    return false
  }
  return enclosingKind === 'interface' || hasModifier('public') || hasModifier('protected')
}

export const javaParser = parser.configure({
  props: [symbolProp.add(SPECS), exportRuleProp.add({Program: () => isExported})],
})
