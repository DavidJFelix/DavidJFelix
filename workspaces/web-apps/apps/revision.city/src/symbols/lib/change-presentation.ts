import type {CSSProperties} from 'react'
import type {SymbolChangeType, SymbolKind} from './code-symbol'

export interface ChangeStyle {
  readonly color: string
  readonly label: string
  readonly sigil: string
  // The inline style that sets `color`, made once so each render passes the same object.
  readonly textStyle: CSSProperties
}

function withTextStyle(style: Omit<ChangeStyle, 'textStyle'>): ChangeStyle {
  return {...style, textStyle: {color: style.color}}
}

// Sigil, label and color per change bucket. Both the letters and the colors are
// the file tree's Git-status vocabulary, so a symbol row and a file row mean the
// same thing by the same mark -- `M` is modified in both. Moved has no Git-status
// counterpart, so it takes an arrow rather than stealing a letter.
export const CHANGE_STYLES: Record<SymbolChangeType, ChangeStyle> = {
  added: withTextStyle({color: 'light-dark(#16a994, #00cab1)', label: 'added', sigil: 'A'}),
  modified: withTextStyle({color: 'light-dark(#1ca1c7, #08c0ef)', label: 'modified', sigil: 'M'}),
  renamed: withTextStyle({color: 'light-dark(#d5a910, #ffd452)', label: 'renamed', sigil: 'R'}),
  moved: withTextStyle({color: 'light-dark(#d5a910, #ffd452)', label: 'moved', sigil: '→'}),
  deleted: withTextStyle({color: 'light-dark(#ff2e3f, #ff6762)', label: 'deleted', sigil: 'D'}),
}

// Bucket order for the summary line, matching how the rows themselves sort.
export const CHANGE_ORDER: readonly SymbolChangeType[] = [
  'added',
  'modified',
  'renamed',
  'moved',
  'deleted',
]

// Short kind labels, so a row reads "fn parseUrl" rather than spelling out each
// grammar's own vocabulary.
export const KIND_LABELS: Record<SymbolKind, string> = {
  call: 'call',
  class: 'class',
  constant: 'const',
  constructor: 'ctor',
  enum: 'enum',
  field: 'field',
  function: 'fn',
  heading: 'heading',
  impl: 'impl',
  interface: 'interface',
  macro: 'macro',
  method: 'method',
  mixin: 'mixin',
  module: 'module',
  property: 'key',
  rule: 'rule',
  struct: 'struct',
  trait: 'trait',
  type: 'type',
  union: 'union',
  variable: 'var',
}
