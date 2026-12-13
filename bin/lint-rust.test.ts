// cSpell:ignore Asimilar -- `clippy::similar_names` after workflow-command escaping

import {expect, test} from 'bun:test'
import {type Diagnostic, report, toAnnotation} from './lint-rust'

const span = {
  file_name: 'Exercism/rust/rpn-calculator/src/lib.rs',
  line_start: 12,
  line_end: 12,
  column_start: 9,
  column_end: 14,
  is_primary: true,
}

const rendered =
  'warning: binding name is too similar\n  --> Exercism/rust/rpn-calculator/src/lib.rs:12:9\n'

const warning: Diagnostic = {
  level: 'warning',
  message: 'binding name is too similar: `cost`, `cast`',
  code: {code: 'clippy::similar_names'},
  spans: [span],
  rendered,
}

const line = (message: Diagnostic): string => JSON.stringify({reason: 'compiler-message', message})

test('a warning becomes a warning command at its primary span', () => {
  expect(toAnnotation(warning)).toBe(
    '::warning file=Exercism/rust/rpn-calculator/src/lib.rs,line=12,endLine=12,col=9,endColumn=14,title=clippy%3A%3Asimilar_names::binding name is too similar: `cost`, `cast`',
  )
})

test('an error becomes an error command', () => {
  expect(toAnnotation({...warning, level: 'error'})).toStartWith('::error file=')
})

test('a multi-line message and a percent sign are escaped', () => {
  const annotation = toAnnotation({...warning, message: '100% sure\n2nd line'})
  expect(annotation).toEndWith('::100%25 sure%0A2nd line')
})

test('a diagnostic without a primary span, or a note, has no annotation', () => {
  expect(toAnnotation({...warning, spans: []})).toBeNull()
  expect(toAnnotation({...warning, level: 'note'})).toBeNull()
})

test('a diagnostic without a lint code gets a generic title', () => {
  expect(toAnnotation({...warning, code: null})).toContain(',title=rust warning::')
})

test('the report prints each rendered diagnostic once and adds annotations only when asked', () => {
  const lines = [line(warning), line(warning), '{"reason":"build-finished","success":true}', '']
  expect(report({lines, annotate: false})).toEqual([rendered.trimEnd()])
  const annotated = report({lines, annotate: true})
  expect(annotated).toHaveLength(2)
  expect(annotated[1]).toStartWith('::warning ')
})
