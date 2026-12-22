import type {SchemaContext} from 'astro:content'
import {z} from 'astro/zod'
import {expect, test} from 'vitest'
import {blogSchema} from './content.config'

type ImageFormats = [
  z.ZodLiteral<'png'>,
  z.ZodLiteral<'jpg'>,
  z.ZodLiteral<'jpeg'>,
  z.ZodLiteral<'tiff'>,
  z.ZodLiteral<'webp'>,
  z.ZodLiteral<'gif'>,
  z.ZodLiteral<'svg'>,
  z.ZodLiteral<'avif'>,
  z.ZodLiteral<'apng'>,
]

// The image() schema that Astro gives a collection schema, rebuilt for the test.
const imageSchema = z.object({
  src: z.string(),
  width: z.number(),
  height: z.number(),
  format: z.union<ImageFormats>([
    z.literal('png'),
    z.literal('jpg'),
    z.literal('jpeg'),
    z.literal('tiff'),
    z.literal('webp'),
    z.literal('gif'),
    z.literal('svg'),
    z.literal('avif'),
    z.literal('apng'),
  ]),
})

const image: SchemaContext['image'] = () => imageSchema

const schema = blogSchema({image})

test('blog schema accepts minimal valid frontmatter', () => {
  const result = schema.safeParse({
    title: 'Hello',
    description: 'world',
    date: new Date('2025-01-01'),
  })
  expect(result.success).toBe(true)
})

test('blog schema coerces ISO date strings to Date', () => {
  const parsed = schema.parse({
    title: 'x',
    description: 'y',
    date: '2025-12-07',
  })
  expect(parsed.date).toBeInstanceOf(Date)
  expect(parsed.date.getUTCFullYear()).toBe(2025)
})

test('blog schema rejects missing title', () => {
  const result = schema.safeParse({description: 'no title', date: new Date()})
  expect(result.success).toBe(false)
})

test('blog schema rejects missing description', () => {
  const result = schema.safeParse({title: 'no description', date: new Date()})
  expect(result.success).toBe(false)
})

test('blog schema rejects missing date', () => {
  const result = schema.safeParse({title: 'no date', description: 'x'})
  expect(result.success).toBe(false)
})

test('blog schema rejects unparseable date values', () => {
  const result = schema.safeParse({
    title: 'x',
    description: 'y',
    date: 'not-a-date',
  })
  expect(result.success).toBe(false)
})

test('blog schema accepts optional tags as an array of strings', () => {
  const result = schema.safeParse({
    title: 'x',
    description: 'y',
    date: new Date(),
    tags: ['running', 'meta-blog'],
  })
  expect(result.success).toBe(true)
})

test('blog schema accepts optional aiAssistants entries', () => {
  const result = schema.safeParse({
    title: 'x',
    description: 'y',
    date: new Date(),
    aiAssistants: [{name: 'Claude', details: 'editing'}, {name: 'Grammarly'}],
  })
  expect(result.success).toBe(true)
})

test('blog schema rejects aiAssistants entries missing required name', () => {
  const result = schema.safeParse({
    title: 'x',
    description: 'y',
    date: new Date(),
    aiAssistants: [{details: 'no name'}],
  })
  expect(result.success).toBe(false)
})
