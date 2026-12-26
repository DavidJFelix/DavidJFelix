import {assert, expect, test} from 'vitest'
import type {AnswerShape} from './ask-model'
import {
  FINDINGS_ANSWER_SHAPE,
  modelAnswerSchema,
  reviewerFindingSchema,
  SEVERITIES,
} from './findings'
import {CHECK_ANSWER_SHAPE_WITH_TOOLS, CHECK_ANSWER_SHAPE_WITHOUT_TOOLS} from './verify-findings'

const SHAPES = {
  findings: FINDINGS_ANSWER_SHAPE,
  'check with tools': CHECK_ANSWER_SHAPE_WITH_TOOLS,
  'check without tools': CHECK_ANSWER_SHAPE_WITHOUT_TOOLS,
}

const PLAIN_KEYWORDS = ['type', 'properties', 'required', 'items', 'enum']

function keywordsOf(shape: AnswerShape): string[] {
  const inner =
    shape.type === 'object'
      ? Object.values(shape.properties)
      : shape.type === 'array'
        ? [shape.items]
        : []
  return [...Object.keys(shape), ...inner.flatMap(keywordsOf)]
}

function answerInShape(shape: AnswerShape): unknown {
  if (shape.type === 'object') {
    return Object.fromEntries(
      Object.entries(shape.properties).map(([key, value]) => [key, answerInShape(value)]),
    )
  }
  if (shape.type === 'array') {
    return [answerInShape(shape.items)]
  }
  if (shape.type === 'string') {
    return shape.enum?.[0] ?? 'text 1'
  }
  return shape.type === 'integer' ? 1 : true
}

test.each(Object.entries(SHAPES))(
  'the %s answer shape is plain JSON Schema that every provider takes',
  (_name, shape) => {
    expect(PLAIN_KEYWORDS).toEqual(expect.arrayContaining(keywordsOf(shape)))
    expect(JSON.parse(JSON.stringify(shape))).toEqual(shape)
  },
)

test.each(Object.entries(SHAPES))(
  'the %s answer shape requires only fields that it declares',
  (_name, shape) => {
    assert(shape.type === 'object')
    expect(Object.keys(shape.properties)).toEqual(expect.arrayContaining([...shape.required]))
  },
)

test('the findings answer shape declares each field of a reviewer finding, and an answer in it parses', () => {
  assert(FINDINGS_ANSWER_SHAPE.type === 'object')
  const list = FINDINGS_ANSWER_SHAPE.properties.findings
  assert(list.type === 'array' && list.items.type === 'object')
  const answer = answerInShape(FINDINGS_ANSWER_SHAPE)

  expect(Object.keys(list.items.properties).toSorted()).toEqual(
    Object.keys(reviewerFindingSchema.shape).toSorted(),
  )
  expect(list.items.properties.severity).toEqual({type: 'string', enum: SEVERITIES})
  const {findings} = modelAnswerSchema.parse(answer)
  expect(findings.map((finding) => reviewerFindingSchema.parse(finding))).toEqual(findings)
})
