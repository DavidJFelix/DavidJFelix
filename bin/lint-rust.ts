#!/usr/bin/env bun
// Run clippy over the root Cargo workspace and print its diagnostics as usual.
// When GITHUB_ACTIONS is set, also print each warning and error as a workflow
// command, so that CI shows it as an annotation on the PR's changed files. A
// warning stays advisory: the exit code is cargo's own, so only a denied lint
// fails. Locally and in CI this is the same command.
//
// Entry point: `mise run lint:rust`.

import {spawn} from 'bun'
import * as z from 'zod'

const spanSchema = z.object({
  file_name: z.string(),
  line_start: z.number(),
  line_end: z.number(),
  column_start: z.number(),
  column_end: z.number(),
  is_primary: z.boolean(),
})

const diagnosticSchema = z.object({
  level: z.string(),
  message: z.string(),
  code: z.object({code: z.string()}).nullable(),
  spans: z.array(spanSchema),
  rendered: z.string().nullable(),
})
export type Diagnostic = z.infer<typeof diagnosticSchema>

const cargoMessageSchema = z.object({
  reason: z.string().optional(),
  message: diagnosticSchema.optional(),
})

// Workflow command data and property values need these escapes:
// https://github.com/actions/toolkit/blob/main/packages/core/src/command.ts
const escapeData = (text: string): string =>
  text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
const escapeProperty = (text: string): string =>
  escapeData(text).replaceAll(':', '%3A').replaceAll(',', '%2C')

export function toAnnotation(diagnostic: Diagnostic): string | null {
  const command = {warning: 'warning', error: 'error'}[diagnostic.level]
  const span = diagnostic.spans.find((candidate) => candidate.is_primary)
  if (command === undefined || span === undefined) {
    return null
  }
  const properties = [
    `file=${escapeProperty(span.file_name)}`,
    `line=${span.line_start}`,
    `endLine=${span.line_end}`,
    `col=${span.column_start}`,
    `endColumn=${span.column_end}`,
    `title=${escapeProperty(diagnostic.code?.code ?? `rust ${diagnostic.level}`)}`,
  ]
  return `::${command} ${properties.join(',')}::${escapeData(diagnostic.message)}`
}

export interface ReportParams {
  lines: string[]
  annotate: boolean
}

// cargo reports a diagnostic once for each target that compiles the file (a
// library and its test build), so each rendered diagnostic prints only once.
export function report({lines, annotate}: ReportParams): string[] {
  const seen = new Set<string>()
  const output: string[] = []
  for (const line of lines) {
    const parsed = line.startsWith('{')
      ? cargoMessageSchema.safeParse(JSON.parse(line)).data
      : undefined
    const diagnostic = parsed?.reason === 'compiler-message' ? parsed.message : undefined
    if (diagnostic?.rendered && !seen.has(diagnostic.rendered)) {
      seen.add(diagnostic.rendered)
      output.push(diagnostic.rendered.trimEnd())
      const annotation = annotate ? toAnnotation(diagnostic) : null
      if (annotation !== null) {
        output.push(annotation)
      }
    }
  }
  return output
}

if (import.meta.main) {
  const clippy = spawn(
    [
      'cargo',
      'clippy',
      '--workspace',
      '--all-targets',
      '--all-features',
      '--locked',
      '--message-format=json-diagnostic-rendered-ansi',
    ],
    {stdout: 'pipe', stderr: 'inherit'},
  )
  const lines = (await new Response(clippy.stdout).text()).split('\n')
  for (const line of report({lines, annotate: process.env.GITHUB_ACTIONS === 'true'})) {
    console.log(line)
  }
  process.exit(await clippy.exited)
}
