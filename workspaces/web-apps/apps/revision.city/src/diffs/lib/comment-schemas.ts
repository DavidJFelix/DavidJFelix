import type {AnnotationSide, SelectedLineRange} from '@pierre/diffs'
import * as z from 'zod/mini'

import type {
  DiffsCommentFileByItemId,
  DiffsSavedCommentEntry,
  DiffsSavedCommentEvent,
  DiffsSavedCommentItem,
} from './types'

export const diffSideSchema = z.enum([
  'deletions',
  'additions',
]) satisfies z.ZodMiniType<AnnotationSide>

export const selectedLineRangeSchema = z.object({
  start: z.number(),
  side: z.optional(diffSideSchema),
  end: z.number(),
  endSide: z.optional(diffSideSchema),
}) satisfies z.ZodMiniType<SelectedLineRange>

const savedCommentEntrySchema = z.object({
  author: z.string(),
  itemId: z.string(),
  key: z.string(),
  lineNumber: z.number(),
  lineType: z.enum(['change', 'context']),
  message: z.string(),
  range: selectedLineRangeSchema,
  side: diffSideSchema,
}) satisfies z.ZodMiniType<DiffsSavedCommentEntry>

export const savedCommentEventSchema =
  savedCommentEntrySchema satisfies z.ZodMiniType<DiffsSavedCommentEvent>

export const savedCommentItemSchema = z.object({
  comments: z.array(savedCommentEntrySchema),
  fileOrder: z.number(),
  itemId: z.string(),
  path: z.string(),
}) satisfies z.ZodMiniType<DiffsSavedCommentItem>

export const commentFileByItemIdSchema = z.readonly(
  z.map(z.string(), z.object({fileOrder: z.number(), path: z.string()})),
) satisfies z.ZodMiniType<DiffsCommentFileByItemId>
