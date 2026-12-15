import {parser} from '@lezer/python'

import type {ExportRuleParams, SymbolSpec} from '../code-symbol'
import {exportRuleProp, symbolProp} from '../code-symbol'
import {wrapperChildren} from './wrapper-children'

const decorators = wrapperChildren({wrapper: 'DecoratedStatement', type: 'Decorator'})

const SPECS: Record<string, SymbolSpec> = {
  FunctionDefinition: {
    kind: 'function',
    name: ['VariableName'],
    container: true,
    leading: decorators,
  },
  ClassDefinition: {kind: 'class', name: ['VariableName'], container: true, leading: decorators},
  // Module-level and class-level bindings only -- `scope` drops assignments
  // made inside function bodies.
  AssignStatement: {kind: 'constant', name: ['VariableName'], scope: 'top-level'},
}

// Code in another file can name a symbol at module or class level when its
// name does not start with `_`. A name such as `__init__` is part of how other
// code uses a class, so it counts.
function isExported({name, enclosingKind}: ExportRuleParams): boolean {
  const isPublicName = !name.startsWith('_') || /^__\w+__$/.test(name)
  return (enclosingKind === undefined || enclosingKind === 'class') && isPublicName
}

export const pythonParser = parser.configure({
  props: [symbolProp.add(SPECS), exportRuleProp.add({Script: () => isExported})],
})
