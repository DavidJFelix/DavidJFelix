import {expect, test} from 'vitest'
import {
  anchorFindings,
  decideOutcome,
  type Finding,
  isAtLeast,
  type ModelFinding,
  modelFindingSchema,
  placeFindings,
  reviewerFindingSchema,
} from './findings'
import {chunkPullRequestFiles, renderChunk} from './review-chunks'

const [chunk] = chunkPullRequestFiles([
  {path: 'a.ts', status: 'modified', patch: '@@ -20,2 +20,3 @@\n ctx\n-old\n+new\n+next'},
])
const rendered = renderChunk(chunk)

const modelFinding = (overrides: Partial<ModelFinding>): ModelFinding => ({
  severity: 'high',
  title: 'Problem',
  body: 'Details',
  checked: true,
  label: 1,
  ...overrides,
})

const finding = (overrides: Partial<Finding>): Finding => ({
  reviewerId: 'correctness',
  path: 'a.ts',
  severity: 'high',
  title: 'Problem',
  body: 'Details',
  checked: true,
  startLine: 1,
  endLine: 1,
  ...overrides,
})

test.each([
  {severity: 'critical', threshold: 'high', expected: true},
  {severity: 'high', threshold: 'high', expected: true},
  {severity: 'medium', threshold: 'high', expected: false},
] as const)('isAtLeast($severity, $threshold) is $expected', ({severity, threshold, expected}) => {
  expect(isAtLeast({severity, threshold})).toBe(expected)
})

test('anchorFindings maps a label to its new-file line', () => {
  const [anchored] = anchorFindings({
    reviewerId: 'security',
    chunk,
    rendered,
    findings: [modelFinding({label: 2, suggestion: 'fixed'})],
  })

  expect(anchored).toEqual({
    reviewerId: 'security',
    path: 'a.ts',
    severity: 'high',
    title: 'Problem',
    body: 'Details',
    checked: true,
    startLine: 21,
    endLine: 21,
    suggestion: 'fixed',
  })
})

test.each([
  {name: 'no path', path: undefined, expected: 1},
  {name: 'a null path', path: null, expected: 1},
  {name: 'the path of the chunk', path: 'a.ts', expected: 1},
  {name: 'the path of another file', path: 'b.ts', expected: 0},
])('anchorFindings keeps a finding with $name only in its own file', ({path, expected}) => {
  const anchored = anchorFindings({
    reviewerId: 'comments',
    chunk,
    rendered,
    findings: [modelFinding({path, label: 1})],
  })

  expect(anchored).toHaveLength(expected)
})

test.each([
  {name: 'true', checked: true, expected: true},
  {name: 'false', checked: false, expected: false},
  {name: 'no value', checked: undefined, expected: false},
  {name: 'a string', checked: 'yes', expected: false},
])('a finding counts as checked only when the model says true: $name', ({checked, expected}) => {
  const parsed = modelFindingSchema.parse({
    severity: 'high',
    title: 'Problem',
    body: 'Details',
    label: 1,
    checked,
  })

  const [anchored] = anchorFindings({reviewerId: 'security', chunk, rendered, findings: [parsed]})

  expect(anchored.checked).toBe(expected)
})

test('anchorFindings turns a valid end label into a line range and keeps its suggestion', () => {
  const [anchored] = anchorFindings({
    reviewerId: 'security',
    chunk,
    rendered,
    findings: [modelFinding({label: 2, endLabel: 3, suggestion: 'fixed'})],
  })

  expect([anchored.startLine, anchored.endLine, anchored.suggestion]).toEqual([21, 22, 'fixed'])
})

test('anchorFindings cuts a range that leaves the chunk or ends before it starts, and drops its suggestion', () => {
  const anchored = anchorFindings({
    reviewerId: 'security',
    chunk,
    rendered,
    findings: [
      modelFinding({label: 2, endLabel: 9, suggestion: 'fixed'}),
      modelFinding({label: 2, endLabel: 1, suggestion: 'fixed'}),
    ],
  })

  expect(anchored.map((item) => [item.startLine, item.endLine, item.suggestion])).toEqual([
    [21, 21, undefined],
    [21, 21, undefined],
  ])
})

test('anchorFindings cuts a range that crosses the gap between two hunks', () => {
  const [twoHunks] = chunkPullRequestFiles([
    {
      path: 'a.ts',
      status: 'modified',
      patch: '@@ -1,1 +1,2 @@\n ctx\n+first\n@@ -10,1 +11,2 @@\n ctx\n+second',
    },
  ])

  const [anchored] = anchorFindings({
    reviewerId: 'correctness',
    chunk: twoHunks,
    rendered: renderChunk(twoHunks),
    findings: [modelFinding({label: 2, endLabel: 4, suggestion: 'fixed'})],
  })

  expect([anchored.startLine, anchored.endLine, anchored.suggestion]).toEqual([2, 2, undefined])
})

test('anchorFindings drops a finding whose label is not in the chunk', () => {
  expect(
    anchorFindings({reviewerId: 'security', chunk, rendered, findings: [modelFinding({label: 9})]}),
  ).toEqual([])
})

// In the chunk, labels 1 to 3 are the new-file lines 20 to 22.
test('placeFindings gives a file line of the chunk its label', () => {
  const given = modelFinding({path: 'a.ts', label: 21})

  expect(placeFindings({chunk, rendered, findings: [given]})).toEqual([
    {outcome: 'repaired', finding: {...given, label: 2}, given},
  ])
})

test('placeFindings gives a file line range of the chunk its labels and keeps its suggestion', () => {
  const given = modelFinding({path: 'a.ts', label: 21, endLabel: 22, suggestion: 'fixed'})

  const [placed] = placeFindings({chunk, rendered, findings: [given]})
  const [anchored] = anchorFindings({
    reviewerId: 'security',
    chunk,
    rendered,
    findings: [placed.finding],
  })

  expect(placed).toEqual({
    outcome: 'repaired',
    finding: {...given, label: 2, endLabel: 3},
    given,
  })
  expect([anchored.startLine, anchored.endLine, anchored.suggestion]).toEqual([21, 22, 'fixed'])
})

test('placeFindings cuts a repaired range to its first line when the end is not a file line of the chunk', () => {
  const given = modelFinding({path: 'a.ts', label: 21, endLabel: 30, suggestion: 'fixed'})

  expect(placeFindings({chunk, rendered, findings: [given]})).toEqual([
    {
      outcome: 'repaired',
      finding: {...given, label: 2, endLabel: null, suggestion: null},
      given,
    },
  ])
})

test('placeFindings drops a finding whose label and end label are outside the chunk', () => {
  const given = modelFinding({path: 'a.ts', label: 40, endLabel: 41})

  expect(placeFindings({chunk, rendered, findings: [given]})).toEqual([
    {outcome: 'dropped', finding: given, reason: 'label not in chunk'},
  ])
})

test('placeFindings keeps a label of the chunk as it is, also with an end label outside the chunk', () => {
  const given = modelFinding({path: 'a.ts', label: 2, endLabel: 22})

  expect(placeFindings({chunk, rendered, findings: [given]})).toEqual([
    {outcome: 'kept', finding: given},
  ])
})

test('placeFindings drops a finding on a removed line, which has no new-file line', () => {
  // Old lines 41 and 42 are removed; new line 41 is label 2.
  const [removed] = chunkPullRequestFiles([
    {path: 'a.ts', status: 'modified', patch: '@@ -40,3 +40,2 @@\n ctx\n-old1\n-old2\n+new'},
  ])
  const given = modelFinding({path: 'a.ts', label: 42})

  expect(
    placeFindings({chunk: removed, rendered: renderChunk(removed), findings: [given]}),
  ).toEqual([{outcome: 'dropped', finding: given, reason: 'label not in chunk'}])
})

test.each([
  {name: 'no path', path: undefined, reason: 'label not in chunk'},
  {name: 'a null path', path: null, reason: 'label not in chunk'},
  {name: 'the path of another file', path: 'b.ts', reason: 'other file'},
])('placeFindings does not repair a file line of a finding with $name', ({path, reason}) => {
  const given = modelFinding({path, label: 21})

  expect(placeFindings({chunk, rendered, findings: [given]})).toEqual([
    {outcome: 'dropped', finding: given, reason},
  ])
})

test('placeFindings drops a finding about another file, also with a label of the chunk', () => {
  const given = modelFinding({path: 'b.ts', label: 2})

  expect(placeFindings({chunk, rendered, findings: [given]})).toEqual([
    {outcome: 'dropped', finding: given, reason: 'other file'},
  ])
})

test('decideOutcome reports medium and above and fails on high and above', () => {
  const outcome = decideOutcome([
    finding({severity: 'low', startLine: 1, endLine: 1}),
    finding({severity: 'medium', startLine: 2, endLine: 2}),
    finding({severity: 'high', startLine: 3, endLine: 3}),
  ])

  expect(outcome.reported.map((item) => item.severity)).toEqual(['high', 'medium'])
  expect(outcome.failed).toBe(true)
})

test('decideOutcome passes when nothing reaches the fail severity', () => {
  expect(decideOutcome([finding({severity: 'medium'})]).failed).toBe(false)
})

test('decideOutcome fails when a chunk review failed', () => {
  expect(decideOutcome([], {failedChunkReviewCount: 1}).failed).toBe(true)
})

test('decideOutcome fails when a file has a diff line that is too long', () => {
  expect(decideOutcome([], {lineTooLongCount: 1}).failed).toBe(true)
})

test('decideOutcome keeps only the most severe of findings that end on the same line', () => {
  const outcome = decideOutcome([
    finding({reviewerId: 'correctness', severity: 'medium', startLine: 3, endLine: 3}),
    finding({reviewerId: 'security', severity: 'critical', startLine: 1, endLine: 3}),
  ])

  expect(outcome.reported.map((item) => item.reviewerId)).toEqual(['security'])
})

test('decideOutcome keeps a finding inside the range of a more severe finding', () => {
  const outcome = decideOutcome([
    finding({reviewerId: 'comments', severity: 'critical', startLine: 1, endLine: 40}),
    finding({reviewerId: 'correctness', severity: 'high', startLine: 12, endLine: 12}),
  ])

  expect(outcome.reported.map((item) => item.reviewerId)).toEqual(['comments', 'correctness'])
})

test('decideOutcome lists unchecked findings apart, and they do not fail the review', () => {
  const outcome = decideOutcome([
    finding({severity: 'critical', checked: false, startLine: 1, endLine: 1}),
    finding({severity: 'medium', startLine: 2, endLine: 2}),
    finding({severity: 'low', checked: false, startLine: 3, endLine: 3}),
  ])

  expect(outcome.reported.map((item) => item.severity)).toEqual(['medium'])
  expect(outcome.unchecked.map((item) => item.severity)).toEqual(['critical'])
  expect(outcome.failed).toBe(false)
})

test('decideOutcome reports a checked finding on the line of a more severe unchecked one', () => {
  const outcome = decideOutcome([
    finding({reviewerId: 'security', severity: 'critical', checked: false}),
    finding({reviewerId: 'correctness', severity: 'medium'}),
  ])

  expect(outcome.reported.map((item) => item.reviewerId)).toEqual(['correctness'])
  expect(outcome.unchecked.map((item) => item.reviewerId)).toEqual(['security'])
})

test('decideOutcome keeps findings on the same line of different files', () => {
  const outcome = decideOutcome([finding({path: 'a.ts'}), finding({path: 'b.ts'})])

  expect(outcome.reported).toHaveLength(2)
})

test.each([
  {name: 'a placeholder title', title: '...', body: 'Details'},
  {name: 'a placeholder body', title: 'Problem', body: '…'},
  {name: 'an empty title', title: '', body: 'Details'},
])('a finding with $name is malformed', ({title, body}) => {
  const parsed = modelFindingSchema.safeParse({severity: 'high', title, body, label: 1})

  expect(parsed.success).toBe(false)
})

test.each([
  {name: 'dots', suggestion: '...'},
  {name: 'blank lines', suggestion: '\n  \n'},
])('anchorFindings drops a suggestion of $name and keeps the finding', ({suggestion}) => {
  const [anchored] = anchorFindings({
    reviewerId: 'correctness',
    chunk,
    rendered,
    findings: [modelFinding({label: 2, suggestion})],
  })

  expect(anchored).toMatchObject({title: 'Problem', endLine: 21})
  expect(anchored).not.toHaveProperty('suggestion')
})

test('anchorFindings keeps an empty suggestion, which deletes the flagged lines', () => {
  const [anchored] = anchorFindings({
    reviewerId: 'correctness',
    chunk,
    rendered,
    findings: [modelFinding({label: 2, suggestion: ''})],
  })

  expect(anchored.suggestion).toBe('')
})

test('anchorFindings clips a long title and body and drops a long suggestion', () => {
  const [anchored] = anchorFindings({
    reviewerId: 'security',
    chunk,
    rendered,
    findings: [
      modelFinding({title: 't'.repeat(250), body: 'b'.repeat(3500), suggestion: 's'.repeat(3001)}),
    ],
  })

  expect(anchored.title).toBe(`${'t'.repeat(197)}...`)
  expect(anchored.body).toBe(`${'b'.repeat(2997)}...`)
  expect(anchored).not.toHaveProperty('suggestion')
})

test('anchorFindings keeps the 20 most severe findings of one answer', () => {
  const findings = [
    ...Array.from({length: 25}, () => modelFinding({severity: 'low'})),
    modelFinding({severity: 'critical', title: 'Worst'}),
  ]

  const anchored = anchorFindings({reviewerId: 'security', chunk, rendered, findings})

  expect(anchored).toHaveLength(20)
  expect(anchored[0]).toMatchObject({severity: 'critical', title: 'Worst'})
})

const proof = {
  quotes: [
    {claim: 'It drops the value.', quote: 'drop(value)', file: {path: 'a.ts'}},
    {claim: 'The helper gives null.', file: {path: 'src/b.ts', lines: {first: 3, last: 4}}},
    {quote: 'call(value)', unresolvedPath: 'lib/c.ts'},
  ],
  conclusion: 'So the value is lost.',
}

test.each([
  {name: 'with a conclusion', checked: proof},
  {name: 'without a conclusion', checked: {quotes: proof.quotes}},
])('anchorFindings carries the proof of a finding over: $name', ({checked}) => {
  const [anchored] = anchorFindings({
    reviewerId: 'correctness',
    chunk,
    rendered,
    findings: [modelFinding({proof: checked})],
  })

  expect(anchored.proof).toEqual(checked)
  expect(anchored.body).toBe('Details')
})

test('anchorFindings gives a quote of the chunk the file lines where the chunk has it', () => {
  const quotes = [
    {quote: 'new\nnext', file: {path: 'a.ts'}},
    {quote: 'new', file: {path: 'a.ts', lines: {first: 2, last: 2}}},
    {quote: 'in another part of the file', file: {path: 'a.ts', lines: {first: 7, last: 7}}},
    {quote: 'new', file: {path: 'src/b.ts'}},
  ]
  const [anchored] = anchorFindings({
    reviewerId: 'correctness',
    chunk,
    rendered,
    findings: [modelFinding({proof: {quotes}})],
  })

  expect(anchored.proof?.quotes).toStrictEqual([
    {quote: 'new\nnext', file: {path: 'a.ts', lines: {first: 21, last: 22}}},
    {quote: 'new', file: {path: 'a.ts', lines: {first: 21, last: 21}}},
    ...quotes.slice(2),
  ])
})

test('anchorFindings clips a long proof', () => {
  const longPath = `${'d/'.repeat(100)}a.ts`
  const [anchored] = anchorFindings({
    reviewerId: 'correctness',
    chunk,
    rendered,
    findings: [
      modelFinding({
        proof: {
          quotes: [
            {claim: 'c'.repeat(250), quote: 'q'.repeat(450), unresolvedPath: 'p'.repeat(250)},
            {claim: 'Its path is too long to show.', file: {path: longPath}},
            ...Array.from({length: 4}, () => ({claim: 'One more.'})),
          ],
          conclusion: 'e'.repeat(1400),
        },
      }),
    ],
  })

  expect(anchored.proof).toEqual({
    quotes: [
      {
        claim: `${'c'.repeat(197)}...`,
        quote: `${'q'.repeat(397)}...`,
        unresolvedPath: `${'p'.repeat(197)}...`,
      },
      {claim: 'Its path is too long to show.'},
      ...Array.from({length: 2}, () => ({claim: 'One more.'})),
    ],
    conclusion: `${'e'.repeat(1297)}...`,
  })
})

const savedFinding = {severity: 'high', title: 'Problem', body: 'Details', checked: true, label: 1}

test('modelFindingSchema reads a saved finding with the proof of its check and one from before the proof', () => {
  expect(modelFindingSchema.parse({...savedFinding, proof})).toEqual({...savedFinding, proof})
  expect(modelFindingSchema.parse(savedFinding)).toEqual(savedFinding)
})

test.each([
  {name: 'a proof in the saved shape', proof},
  {name: 'a proof as text', proof: 'a.ts line 2 drops the value.'},
])('reviewerFindingSchema takes no proof from a reviewer: $name', ({proof: fromReviewer}) => {
  expect(reviewerFindingSchema.parse({...savedFinding, proof: fromReviewer})).toEqual(savedFinding)
})
