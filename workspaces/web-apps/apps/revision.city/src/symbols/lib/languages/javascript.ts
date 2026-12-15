import type {Parser, SyntaxNode} from '@lezer/common'
import {parser} from '@lezer/javascript'

import type {ExportRule, ResolveSymbolNameParams, SymbolKind, SymbolSpec} from '../code-symbol'
import {anonymousScopeProp, exportRuleProp, symbolProp} from '../code-symbol'

// Initializers that make a binding a function rather than a value. The
// declarations are the values of `export default function () {}` and
// `export default class {}`.
const FUNCTION_INITIALIZERS = new Set([
  'ArrowFunction',
  'FunctionExpression',
  'ClassExpression',
  'FunctionDeclaration',
  'ClassDeclaration',
])

// The path of an assignment that gives a value to other files: `module.exports`,
// `exports.load`, `module.exports.load`.
const COMMONJS_EXPORT = /^(?:module\.)?exports(?:\.|$)/

const SPECS: Record<string, SymbolSpec> = {
  FunctionDeclaration: {kind: 'function', name: ['VariableDefinition'], container: true},
  ClassDeclaration: {
    kind: 'class',
    name: ['VariableDefinition'],
    container: true,
    leading: decoratorsBeforeExport,
  },
  MethodDeclaration: {
    kind: 'method',
    name: ['PropertyDefinition', 'PrivatePropertyDefinition'],
    container: true,
    resolveKind: resolveMethodKind,
  },
  PropertyDeclaration: {
    kind: 'property',
    name: ['PropertyDefinition', 'PrivatePropertyDefinition'],
  },
  InterfaceDeclaration: {kind: 'interface', name: ['TypeDefinition'], container: true},
  TypeAliasDeclaration: {kind: 'type', name: ['TypeDefinition']},
  EnumDeclaration: {kind: 'enum', name: ['TypeDefinition']},
  NamespaceDeclaration: {kind: 'module', name: ['VariableDefinition'], container: true},
  AmbientFunctionDeclaration: {kind: 'function', name: ['VariableDefinition']},
  // `export default defineConfig({...})` has no name of its own. A named default
  // function or class is already a symbol, so it gets no second row.
  ExportDeclaration: {
    kind: 'constant',
    accept: isAnonymousDefaultExport,
    resolveName: () => 'default',
    resolveKind: resolveBindingKind,
    container: true,
  },
  // Only module- and class-level bindings; `scope` keeps function locals out.
  VariableDeclaration: {
    kind: 'constant',
    name: ['VariableDefinition'],
    scope: 'top-level',
    container: true,
    resolveKind: resolveBindingKind,
  },
  // A call in statement position at module scope is itself the semantic unit:
  // a registered test, a mounted route, an executed side effect. No framework
  // vocabulary -- `test('adds', ...)` and `app.use(...)` are the same fact, a
  // function called at the top level of the module.
  CallExpression: {
    kind: 'call',
    scope: 'top-level',
    accept: isStatementCall,
    resolveName: resolveCallLabel,
  },
  // `module.exports = ...`, `exports.load = ...`, `Button.displayName = ...`:
  // a module-level assignment to a member, named by the member path.
  AssignmentExpression: {
    kind: 'constant',
    scope: 'top-level',
    accept: isMemberAssignmentStatement,
    resolveName: ({node, source}) => calleePath(node.firstChild, source),
    resolveKind: resolveBindingKind,
  },
}

// The grammar has no decorators ahead of `export`. It parses `@Dec() export
// class A {}` as a class with no name that holds only the decorators, then the
// export. Those decorators belong to the exported class.
function decoratorsBeforeExport({node}: ResolveSymbolNameParams): readonly SyntaxNode[] {
  const recovered = node.parent?.type.name === 'ExportDeclaration' ? node.parent.prevSibling : null
  return recovered?.type.name === 'ClassDeclaration' &&
    recovered.getChild('VariableDefinition') === null
    ? recovered.getChildren('Decorator')
    : []
}

function isAnonymousDefaultExport({node}: ResolveSymbolNameParams): boolean {
  if (node.getChild('default') === null) {
    return false
  }
  const declaration = node.getChild('FunctionDeclaration') ?? node.getChild('ClassDeclaration')
  return declaration === null || declaration.getChild('VariableDefinition') === null
}

function isMemberAssignmentStatement({node}: ResolveSymbolNameParams): boolean {
  return (
    node.parent?.type.name === 'ExpressionStatement' &&
    node.firstChild?.type.name === 'MemberExpression'
  )
}

// Statement position only: an initializer or argument is part of the symbol
// that contains it, not a module-level action of its own. Top-level `await`
// still counts -- the statement is the call.
function isStatementCall({node}: ResolveSymbolNameParams): boolean {
  const parent = node.parent
  if (parent === null) {
    return false
  }
  if (parent.type.name === 'ExpressionStatement') {
    return true
  }
  return (
    parent.type.name === 'AwaitExpression' && parent.parent?.type.name === 'ExpressionStatement'
  )
}

// Callee identifier path plus the first literal argument when there is one:
// `test('adds numbers')`, `vi.mock('@pierre/icons')`, `startServer`. The
// literal is what keeps twenty sibling `test(...)` calls tellable apart.
function resolveCallLabel({node, source}: ResolveSymbolNameParams): string | undefined {
  const path = calleePath(node.firstChild, source)
  if (path === undefined) {
    return undefined
  }
  const title = node.getChild('ArgList')?.getChild('String')
  return title === null || title === undefined
    ? path
    : `${path}(${source.slice(title.from, title.to)})`
}

// Flattens member and curried forms -- `it.only(...)`, `test.each(rows)(...)`
// -- to a dotted identifier path, dropping intermediate arguments.
function calleePath(callee: SyntaxNode | null, source: string): string | undefined {
  if (callee === null) {
    return undefined
  }
  if (callee.type.name === 'VariableName') {
    return source.slice(callee.from, callee.to)
  }
  if (callee.type.name === 'CallExpression') {
    return calleePath(callee.firstChild, source)
  }
  if (callee.type.name === 'MemberExpression') {
    const base = calleePath(callee.firstChild, source)
    const property = callee.getChild('PropertyName')
    if (base === undefined || property === null) {
      return undefined
    }
    return `${base}.${source.slice(property.from, property.to)}`
  }
  return undefined
}

// A class member named `constructor` is reported as one so the diff can say so.
function resolveMethodKind({node, source}: ResolveSymbolNameParams): SymbolKind {
  const name = node.getChild('PropertyDefinition')
  return name !== null && source.slice(name.from, name.to) === 'constructor'
    ? 'constructor'
    : 'method'
}

function resolveBindingKind({node}: ResolveSymbolNameParams): SymbolKind {
  return hasFunctionInitializer(node) ? 'function' : 'constant'
}

function hasFunctionInitializer(node: SyntaxNode): boolean {
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (FUNCTION_INITIALIZERS.has(child.type.name)) {
      return true
    }
  }
  return false
}

// The symbol names of the file's own `export {a, b as c}` lists and of
// `export default a`. A list with `from` names symbols of another file.
function collectListedExports({node: top, source}: ResolveSymbolNameParams): ReadonlySet<string> {
  const names = new Set<string>()
  for (let statement = top.firstChild; statement !== null; statement = statement.nextSibling) {
    if (statement.type.name !== 'ExportDeclaration' || statement.getChild('from') !== null) {
      continue
    }
    const listed = statement.getChild('ExportGroup')?.getChildren('VariableName') ?? []
    for (const local of [...listed, ...statement.getChildren('VariableName')]) {
      if (local.prevSibling?.type.name !== 'as') {
        names.add(source.slice(local.from, local.to))
      }
    }
  }
  return names
}

// Code in another file can name a declaration under `export`, a name in an
// export list, and what the file gives to `module.exports` or `exports`. A
// class member is exported unless it is private.
function createExportRule(file: ResolveSymbolNameParams): ExportRule {
  const listed = collectListedExports(file)
  return ({node, source, name, enclosingKind}) => {
    if (node.type.name === 'ExportDeclaration') {
      return true
    }
    if (node.type.name === 'CallExpression') {
      return false
    }
    if (node.type.name === 'AssignmentExpression') {
      return COMMONJS_EXPORT.test(name)
    }
    if (node.parent?.type.name === 'ClassBody') {
      return !isPrivateMember({node, source})
    }
    return isUnderExport(node) || (enclosingKind === undefined && listed.has(name))
  }
}

function isPrivateMember({node, source}: ResolveSymbolNameParams): boolean {
  const privacy = node.getChild('Privacy')
  return (
    node.getChild('PrivatePropertyDefinition') !== null ||
    (privacy !== null && source.slice(privacy.from, privacy.to) === 'private')
  )
}

// In `export declare function f()`, the `declare` node is between the export
// and the declaration.
function isUnderExport(node: SyntaxNode): boolean {
  const parent = node.parent?.type.name === 'AmbientDeclaration' ? node.parent.parent : node.parent
  return parent?.type.name === 'ExportDeclaration'
}

// Dialects are configured per file type rather than parsed once: the `ts`
// dialect rejects JSX-ambiguous syntax and vice versa, so each gets its own
// parser instance with the symbol table attached.
function createParser(dialect: string): Parser {
  return parser.configure({
    dialect,
    props: [
      symbolProp.add(SPECS),
      anonymousScopeProp.add({ArrowFunction: true, FunctionExpression: true}),
      exportRuleProp.add({Script: createExportRule}),
    ],
  })
}

export const javascriptParser = createParser('')
export const jsxParser = createParser('jsx')
export const typescriptParser = createParser('ts')
export const tsxParser = createParser('ts jsx')
