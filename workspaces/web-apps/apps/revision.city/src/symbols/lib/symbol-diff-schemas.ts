import * as z from 'zod/mini'

import type {SymbolDiff} from './code-symbol'
import type {SymbolDiffRequest, SymbolDiffStreamResult} from './symbol-diff-client'

const symbolRangeSchema = z.object({startLine: z.number(), endLine: z.number()})

const symbolChangeSchema = z.object({
  type: z.enum(['added', 'deleted', 'modified', 'moved', 'renamed']),
  kind: z.enum([
    'call',
    'class',
    'constant',
    'constructor',
    'enum',
    'field',
    'function',
    'heading',
    'impl',
    'interface',
    'macro',
    'method',
    'mixin',
    'module',
    'property',
    'rule',
    'struct',
    'trait',
    'type',
    'union',
    'variable',
  ]),
  name: z.string(),
  qualifiedName: z.string(),
  previousQualifiedName: z.optional(z.string()),
  oldRange: z.optional(symbolRangeSchema),
  newRange: z.optional(symbolRangeSchema),
  similarity: z.optional(z.number()),
  bodyChanged: z.optional(z.boolean()),
  detail: z.optional(
    z.object({
      lengthBefore: z.number(),
      lengthAfter: z.number(),
      item: z.optional(z.literal('overload')),
      edits: z.readonly(
        z.array(
          z.object({
            type: z.enum(['inserted', 'deleted']),
            index: z.number(),
            preview: z.string(),
            range: symbolRangeSchema,
            aheadOf: z.optional(z.readonly(z.array(z.string()))),
          }),
        ),
      ),
    }),
  ),
  isExported: z.optional(z.boolean()),
  exportChange: z.optional(z.enum(['gained', 'lost'])),
  oldDeclaration: z.optional(z.string()),
  newDeclaration: z.optional(z.string()),
  bodyHash: z.optional(z.string()),
})

export const symbolDiffSchema = z.object({
  path: z.string(),
  language: z.nullable(z.string()),
  changes: z.readonly(z.array(symbolChangeSchema)),
  summary: z.object({
    added: z.number(),
    deleted: z.number(),
    modified: z.number(),
    moved: z.number(),
    renamed: z.number(),
  }),
  skipped: z.optional(z.literal('too-large')),
}) satisfies z.ZodMiniType<SymbolDiff>

export const symbolDiffRequestSchema = z.object({
  itemId: z.string(),
  name: z.string(),
  prevName: z.optional(z.string()),
  type: z.string(),
}) satisfies z.ZodMiniType<SymbolDiffRequest>

export const symbolDiffStreamResultSchema = z.object({
  itemId: z.string(),
  name: z.string(),
  diff: z.optional(symbolDiffSchema),
  error: z.optional(z.string()),
}) satisfies z.ZodMiniType<SymbolDiffStreamResult>
