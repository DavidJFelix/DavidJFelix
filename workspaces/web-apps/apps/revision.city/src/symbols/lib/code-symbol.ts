import type {SyntaxNode} from '@lezer/common'
import {NodeProp} from '@lezer/common'

// The vocabulary of things a diff can talk about. Deliberately broader than any
// single language: each grammar maps its own node types onto this set so the
// viewer renders one consistent legend regardless of file type.
export type SymbolKind =
  | 'call'
  | 'class'
  | 'constant'
  | 'constructor'
  | 'enum'
  | 'field'
  | 'function'
  | 'heading'
  | 'impl'
  | 'interface'
  | 'macro'
  | 'method'
  | 'mixin'
  | 'module'
  | 'property'
  | 'rule'
  | 'struct'
  | 'trait'
  | 'type'
  | 'union'
  | 'variable'

// How a symbol fared between two revisions. Mirrors sem's change buckets so a
// higher-fidelity backend could later fill the same shape.
export type SymbolChangeType = 'added' | 'deleted' | 'modified' | 'moved' | 'renamed'

export interface SymbolRange {
  readonly startLine: number
  readonly endLine: number
}

// Character offsets into one revision's source. Ranges are for display and
// navigation; spans are for containment tests, where line granularity would
// let two nodes sharing a line swallow each other.
export interface SymbolSpan {
  readonly from: number
  readonly to: number
}

// One element of a sequence-valued symbol (a JSON array property). Elements are
// fingerprints rather than symbols, so a 200-word array costs nothing against
// the per-file symbol budget and adds no rows of its own.
export interface SequenceElement {
  readonly hash: string
  readonly preview: string
  readonly range: SymbolRange
  readonly span: SymbolSpan
  // True when the element contains symbols of its own (an object in an array).
  // An in-place edit to such an element is reported by those symbols' rows, so
  // the sequence diff stays quiet about the pair rather than double-reporting.
  readonly hasSymbols: boolean
}

export interface SequenceEdit {
  readonly type: 'inserted' | 'deleted'
  // Position in the revision the element exists in: the new array for inserted,
  // the old array for deleted.
  readonly index: number
  readonly preview: string
  readonly range: SymbolRange
  // Only on an added overload in a language that tries overloads in order:
  // the kept overloads that it now comes before.
  readonly aheadOf?: readonly string[]
}

// Element-level summary of how an array-valued symbol changed: `words: 167 ->
// 169, "ciphertext" inserted at index 9` instead of a bare `modified`.
export interface SequenceDetail {
  readonly lengthBefore: number
  readonly lengthAfter: number
  // What the sequence holds: array elements, or the overloads of a function.
  readonly item?: 'overload'
  readonly edits: readonly SequenceEdit[]
}

export interface CodeSymbol {
  readonly kind: SymbolKind
  readonly name: string
  // The qualified name without the `#n` suffix, and the position (from 1) of
  // the symbol among the symbols of the same kind with that path. A `#12`
  // that the author wrote in a name stays in the path.
  readonly basePath: string
  readonly occurrence: number
  // Dotted path through enclosing containers, e.g. `Widget.render`. Carries an
  // `#n` suffix when siblings collide (overloads, repeated headings).
  readonly qualifiedName: string
  readonly range: SymbolRange
  // Hash of the node-type skeleton, with a close marker after each node's
  // children, and with identifier text and trivia dropped -- equal hashes mean
  // structurally identical bodies, which is what lets a rename be told apart
  // from a rewrite.
  readonly structuralHash: string
  // Hash of the symbol's tokens (leaf text and the text between children,
  // split on white space) plus its skeleton. Distinguishes modified from
  // untouched once identity is already established.
  readonly contentHash: string
  // As above, minus anything nested that is itself a symbol. A class whose only
  // change is one method's body keeps its own hash, so the change is reported
  // against the method alone.
  readonly ownContentHash: string
  readonly tokens: readonly string[]
  readonly span: SymbolSpan
  // Present when the symbol's value is an ordered sequence (a JSON array
  // property), holding one fingerprint per element for the sequence diff.
  readonly elements?: readonly SequenceElement[]
  // True when code in another file can name the symbol. Absent when the
  // language has no export rule yet.
  readonly isExported?: boolean
  // The text of the symbol from its start to the start of its body, with each
  // run of white space as one space and no space just inside a bracket. Absent
  // when the symbol has no body, and when the text is over the length limit.
  readonly declaration?: string
}

export interface SymbolChange {
  readonly type: SymbolChangeType
  readonly kind: SymbolKind
  readonly name: string
  readonly qualifiedName: string
  readonly previousQualifiedName?: string
  readonly oldRange?: SymbolRange
  readonly newRange?: SymbolRange
  // Only present on fuzzy renames -- the token overlap that justified the match.
  readonly similarity?: number
  // Only present on renames and moves whose body also changed.
  readonly bodyChanged?: boolean
  // Only present on modified sequence-valued symbols whose elements moved:
  // which indexes gained or lost an element.
  readonly detail?: SequenceDetail
  // True when code in another file can name the symbol in the old or the new
  // revision. Absent when the language has no export rule yet.
  readonly isExported?: boolean
  // Only present when the symbol is exported in one revision and not in the other: `gained` when
  // only the new symbol is exported, `lost` when only the old one is.
  readonly exportChange?: 'gained' | 'lost'
  // The declaration of the symbol in the old revision and in the new one. Each
  // is absent when the symbol is not in that revision or has no declaration.
  readonly oldDeclaration?: string
  readonly newDeclaration?: string
  // Only present on added and deleted changes: the hash of the symbol's tokens
  // without its own name. An added change and a deleted change with the same
  // hash have the same tokens, but Python indentation is not a token.
  readonly bodyHash?: string
}

export interface SymbolDiffSummary {
  readonly added: number
  readonly deleted: number
  readonly modified: number
  readonly moved: number
  readonly renamed: number
}

export interface SymbolDiff {
  readonly path: string
  readonly language: string | null
  readonly changes: readonly SymbolChange[]
  readonly summary: SymbolDiffSummary
  // Set when the file was too large to diff. The change list is then empty, but
  // the file can still hold changes.
  readonly skipped?: 'too-large'
}

export interface ResolveSymbolNameParams {
  node: SyntaxNode
  source: string
}

export interface SymbolSpec {
  readonly kind: SymbolKind
  // Narrows `kind` per occurrence, for node types that serve double duty -- a
  // `const` binding is a function when it holds one and a constant otherwise.
  readonly resolveKind?: (params: ResolveSymbolNameParams) => SymbolKind | undefined
  // `top-level` drops the symbol when it sits inside a function body, which is
  // what keeps local variables out of the symbol list.
  readonly scope?: 'top-level'
  // Direct-child node types holding the name, in priority order. Each entry may
  // be a `>`-separated path (`FunctionDeclarator>Identifier`).
  readonly name?: readonly string[]
  // Search the whole subtree for `name` rather than direct children, stopping
  // before bodies. Needed where declarators nest arbitrarily (C++).
  readonly deep?: boolean
  // Contributes its own name to the qualified path of symbols nested inside it.
  readonly container?: boolean
  // Escape hatch for grammars whose name is not a node -- a CSS selector list,
  // a markdown heading's text.
  readonly resolveName?: (params: ResolveSymbolNameParams) => string | undefined
  // The type that owns a member declared outside it (a Go method's receiver).
  // The owner goes in front of the name in the qualified path; `name` stays the
  // bare member name.
  readonly resolveOwner?: (params: ResolveSymbolNameParams) => string | undefined
  // The value nodes forming an ordered sequence this symbol owns (a JSON array
  // property's elements), or undefined when it owns none. Elements become
  // fingerprints on the symbol, giving the matcher an element-level diff.
  readonly resolveSequence?: (params: ResolveSymbolNameParams) => readonly SyntaxNode[] | undefined
  // Skip the node unless this returns true. Lets one node type serve two roles
  // (a `const` binding is only a function when its initializer is one).
  readonly accept?: (params: ResolveSymbolNameParams) => boolean
  // The nodes ahead of the symbol that belong to it (decorators, attributes).
  // They are part of the symbol's range, span and hashes, not of an enclosing
  // symbol.
  readonly leading?: (params: ResolveSymbolNameParams) => readonly SyntaxNode[]
}

export interface ExportRuleParams extends ResolveSymbolNameParams {
  name: string
  // Undefined for a symbol at the top level of the file.
  enclosingKind?: SymbolKind
}

// Tells if code in another file can name a symbol. The extractor calls it
// only when the symbol around this one is exported, or when there is none:
// a member of a symbol that is not exported is never exported.
export type ExportRule = (params: ExportRuleParams) => boolean

// Attached to node types via `parser.configure({props})`, which every Lezer
// parser supports. Because the prop rides on the node type rather than a lookup
// table keyed by name, mixed-language trees (JS in HTML, CSS in a template)
// resolve correctly with no extra bookkeeping in the walker.
export const symbolProp = new NodeProp<SymbolSpec>({perNode: false})

// Marks node types that open an executable scope without being symbols
// themselves -- anonymous callbacks, closures, function literals. A declaration
// inside one is a local even though no symbol frame encloses it, so `top-level`
// scoping must count these too.
export const anonymousScopeProp = new NodeProp<boolean>({perNode: false})

// Attached to the top node type of a language that has an export rule. The
// extractor makes the rule once for each file, so a rule can first read the
// whole file, for example the names in a JavaScript `export {a, b}` list.
export const exportRuleProp = new NodeProp<(file: ResolveSymbolNameParams) => ExportRule>({
  perNode: false,
})

// The `isExported` field of a change: true when one of the symbols is
// exported, false when none is, and absent when no symbol has a mark.
export function exportMarkOf(symbols: readonly CodeSymbol[]): Pick<SymbolChange, 'isExported'> {
  const marks = symbols.flatMap((symbol) =>
    symbol.isExported === undefined ? [] : [symbol.isExported],
  )
  return marks.length === 0 ? {} : {isExported: marks.includes(true)}
}

export interface ExportChangeOfParams {
  oldSymbols: readonly CodeSymbol[]
  newSymbols: readonly CodeSymbol[]
}

export function exportChangeOf({
  oldSymbols,
  newSymbols,
}: ExportChangeOfParams): Pick<SymbolChange, 'exportChange'> {
  const wasExported = exportMarkOf(oldSymbols).isExported
  const isExported = exportMarkOf(newSymbols).isExported
  if (wasExported === undefined || isExported === undefined || wasExported === isExported) {
    return {}
  }
  return {exportChange: isExported ? 'gained' : 'lost'}
}
