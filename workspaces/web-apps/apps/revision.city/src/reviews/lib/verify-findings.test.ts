import {array, assert, asyncProperty, jsonValue, record} from 'fast-check'
import {expect, test, vi} from 'vitest'
import type {AskModel} from './ask-model'
import type {ModelFinding} from './findings'
import {type Chat, OpenRouterError} from './openrouter'
import type {RepositorySnapshot} from './repository-snapshot'
import {createReviewTools} from './review-tools'
import {createToolLoop} from './tool-loop'
import {
  CHECK_ANSWER_SHAPE_WITH_TOOLS,
  CHECK_ANSWER_SHAPE_WITHOUT_TOOLS,
  MAX_VERIFIED_FINDINGS,
  verifyFindings,
} from './verify-findings'
import type {LogWideEvent} from './wide-event'

const usage = {promptTokens: 10, completionTokens: 5, costUsd: 0.01}

const finding = (changes: Partial<ModelFinding> = {}): ModelFinding => ({
  severity: 'high',
  title: 'Bug',
  body: 'Breaks',
  checked: true,
  label: 2,
  ...changes,
})

const answering = (...contents: string[]) => {
  let calls = 0
  return vi.fn<Chat>(async () => ({
    content: contents[Math.min(calls++, contents.length - 1)],
    toolCalls: [],
    usage,
  }))
}

const verify = (findings: ModelFinding[], chat: Chat) =>
  verifyFindings({
    findings,
    prompt: 'File: src/a.ts',
    chunkPath: 'src/a.ts',
    askModel: createToolLoop({chat}),
    model: 'vendor/model',
  })

const CONFIRMED = '{"confirmed": true, "proof": "a.ts line 2 drops the value."}'

test('verifyFindings gives a confirmed finding the proof of its check and keeps its body', async () => {
  const chat = answering(CONFIRMED)

  const verified = await verify([finding()], chat)

  expect(verified).toEqual({
    findings: [finding({proof: {quotes: [], conclusion: 'a.ts line 2 drops the value.'}})],
    usage,
    reads: [],
  })
  const [{messages}] = chat.mock.calls[0]
  expect(messages[0].content).toContain('You see only the diff piece.')
  expect(messages[0].content).toContain('"path": "src/a.ts", "quote": ')
  expect(messages[0].content).not.toContain('"line"')
  expect(messages[0].content).toContain(
    'Those numbers are labels for this piece, not file line numbers.',
  )
  expect(messages[1].content).toBe(
    'File: src/a.ts\n\nFinding to check:\n{"severity":"high","title":"Bug","body":"Breaks","label":2,"endLabel":2}',
  )
})

test('verifyFindings marks a rejected finding as not checked', async () => {
  const chat = answering('{"confirmed": false, "proof": "Line 1 checks for null."}')

  const verified = await verify([finding()], chat)

  expect(verified.findings).toEqual([finding({checked: false})])
  expect(verified.error).toBeUndefined()
})

test.each([
  {verdict: 'confirmed', answer: CONFIRMED},
  {verdict: 'rejected', answer: '{"confirmed": false, "proof": "No."}'},
  {verdict: 'unparsed', answer: 'No JSON'},
])('verifyFindings logs the verdict $verdict for a checked finding', async ({verdict, answer}) => {
  const log = vi.fn<LogWideEvent>()

  await verifyFindings({
    findings: [finding({checked: false}), finding({severity: 'critical'})],
    prompt: 'File: src/a.ts',
    chunkPath: 'src/a.ts',
    askModel: createToolLoop({chat: answering(answer)}),
    model: 'vendor/model',
    eventFields: {reviewer: 'correctness', path: 'a.ts'},
    log,
  })

  expect(log.mock.calls).toEqual([
    [
      {
        event: 'finding check',
        reviewer: 'correctness',
        path: 'a.ts',
        finding: 2,
        severity: 'critical',
        verdict,
      },
    ],
  ])
})

test('verifyFindings logs the verdicts of a failed check and of a finding past the limit', async () => {
  const log = vi.fn<LogWideEvent>()
  const chat = vi.fn<Chat>(async () => {
    throw new OpenRouterError('OpenRouter returned 503: busy', true)
  })
  const findings = Array.from({length: MAX_VERIFIED_FINDINGS + 1}, (_, index) =>
    finding({label: index + 1}),
  )

  await verifyFindings({
    findings,
    prompt: 'File: src/a.ts',
    chunkPath: 'src/a.ts',
    askModel: createToolLoop({chat}),
    model: 'vendor/model',
    log,
  })

  expect(log.mock.calls.map(([{verdict}]) => verdict)).toEqual([
    ...Array.from({length: MAX_VERIFIED_FINDINGS}, () => 'failed'),
    'over-limit',
  ])
})

test('verifyFindings checks only the findings that the review would post', async () => {
  const chat = answering('{"confirmed": false, "proof": "No."}')
  const findings = [finding({checked: false}), finding({severity: 'low'})]

  const verified = await verify(findings, chat)

  expect(chat).not.toHaveBeenCalled()
  expect(verified).toEqual({
    findings,
    usage: {promptTokens: 0, completionTokens: 0, costUsd: 0},
    reads: [],
  })
})

test('verifyFindings does not post the findings past the limit', async () => {
  const chat = answering(CONFIRMED)
  const findings = Array.from({length: MAX_VERIFIED_FINDINGS + 1}, (_, index) =>
    finding({label: index + 1}),
  )

  const verified = await verify(findings, chat)

  expect(chat).toHaveBeenCalledTimes(MAX_VERIFIED_FINDINGS)
  expect(verified.findings.map(({checked}) => checked)).toEqual([
    ...Array.from({length: MAX_VERIFIED_FINDINGS}, () => true),
    false,
  ])
})

test('verifyFindings fails and does not post a finding whose check does not parse', async () => {
  const verified = await verify([finding()], answering('{"name": "read_file"}'))

  expect(verified.findings).toEqual([finding({checked: false})])
  expect(verified).toMatchObject({error: 'Finding check 1 did not parse', retryable: false})
})

test('verifyFindings fails and does not post a finding whose check call fails', async () => {
  const chat = vi.fn<Chat>(async () => {
    throw new OpenRouterError('OpenRouter returned 503: busy', true)
  })

  const verified = await verify([finding()], chat)

  expect(verified.findings).toEqual([finding({checked: false})])
  expect(verified).toMatchObject({
    error: 'Finding check 1 failed: Error: OpenRouter returned 503: busy',
    retryable: true,
  })
})

test.each([
  {name: 'no proof', proof: ' '},
  {name: 'a placeholder proof', proof: '...'},
])('verifyFindings fails and does not post a finding whose check gives $name', async ({proof}) => {
  const verified = await verify([finding()], answering(JSON.stringify({confirmed: true, proof})))

  expect(verified.findings).toEqual([finding({checked: false})])
  expect(verified).toMatchObject({error: 'Finding check 1 did not parse', retryable: false})
})

test('verifyFindings fails and does not post a finding whose proof names no file', async () => {
  const log = vi.fn<LogWideEvent>()

  const verified = await verifyFindings({
    findings: [finding()],
    prompt: 'File: src/a.ts',
    chunkPath: 'src/a.ts',
    askModel: createToolLoop({
      chat: answering('{"confirmed": true, "proof": "Line 2 drops the value."}'),
    }),
    model: 'vendor/model',
    log,
  })

  expect(verified.findings).toEqual([finding({checked: false})])
  expect(verified).toMatchObject({
    error: 'Finding check 1 gave a proof that names no file that it saw',
    retryable: false,
  })
  expect(log.mock.calls.map(([{verdict}]) => verdict)).toEqual(['unparsed'])
})

const helperSnapshot: RepositorySnapshot = {
  entries: new Map([
    ['src/b.ts', {type: 'blob', sha: 'b', sizeBytes: 4}],
    ['src/lib/b.ts', {type: 'blob', sha: 'b', sizeBytes: 4}],
  ]),
  readBlob: async () => new TextEncoder().encode('null'),
}

test('verifyFindings takes a proof that names a file that the check read', async () => {
  const chat = vi.fn<Chat>()
  chat
    .mockResolvedValueOnce({
      content: '',
      toolCalls: [{id: 'call-1', name: 'read_file', arguments: '{"path": "src/b.ts"}'}],
      usage,
    })
    .mockResolvedValueOnce({
      content: '{"confirmed": true, "proof": "b.ts L1 is null."}',
      toolCalls: [],
      usage,
    })

  const verified = await verifyFindings({
    findings: [finding()],
    prompt: 'File: src/a.ts',
    chunkPath: 'src/a.ts',
    askModel: createToolLoop({chat}),
    model: 'vendor/model',
    tools: createReviewTools(helperSnapshot),
  })

  expect(verified.error).toBeUndefined()
  expect(verified.findings).toEqual([
    finding({proof: {quotes: [], conclusion: 'b.ts L1 is null.'}}),
  ])
  expect(verified.reads).toEqual([{path: 'src/b.ts', sha: 'b'}])
})

interface VerifyAfterReadsParams {
  answer: unknown
  // The paths that the check reads before it answers.
  readPaths?: string[]
  chunkPath?: string
}

const verifyAfterReads = async ({
  answer,
  readPaths = ['src/b.ts'],
  chunkPath = 'src/a.ts',
}: VerifyAfterReadsParams) => {
  const chat = vi.fn<Chat>()
  chat
    .mockResolvedValueOnce({
      content: '',
      toolCalls: readPaths.map((path, index) => ({
        id: `call-${index}`,
        name: 'read_file',
        arguments: JSON.stringify({path}),
      })),
      usage,
    })
    .mockResolvedValueOnce({content: JSON.stringify(answer), toolCalls: [], usage})
  const verified = await verifyFindings({
    findings: [finding()],
    prompt: `File: ${chunkPath}`,
    chunkPath,
    askModel: createToolLoop({chat}),
    model: 'vendor/model',
    tools: createReviewTools(helperSnapshot),
  })
  return {verified, chat}
}

test('verifyFindings resolves the path of each quote and keeps line numbers only for a file that the check read', async () => {
  const {verified, chat} = await verifyAfterReads({
    answer: {
      confirmed: true,
      proof: [
        {claim: 'The helper gives null.', path: 'src/b.ts', line: 1, endLine: 2, quote: 'null'},
        {claim: 'The name of the file is enough.', path: './b.ts', line: 3},
        {claim: 'The chunk drops it.', path: 'src/a.ts', line: 5, endLine: 6, quote: 'drop()'},
        {claim: 'Another file uses it.', path: 'lib/c.ts', line: 7},
        {claim: 'No file is given.'},
      ],
      conclusion: 'So the value is null.',
    },
  })

  expect(verified.error).toBeUndefined()
  expect(verified.findings).toEqual([
    finding({
      proof: {
        quotes: [
          {
            claim: 'The helper gives null.',
            quote: 'null',
            file: {path: 'src/b.ts', lines: {first: 1, last: 2}},
          },
          {
            claim: 'The name of the file is enough.',
            file: {path: 'src/b.ts', lines: {first: 3, last: 3}},
          },
          {claim: 'The chunk drops it.', quote: 'drop()', file: {path: 'src/a.ts'}},
          {claim: 'Another file uses it.', unresolvedPath: 'lib/c.ts'},
          {claim: 'No file is given.'},
        ],
        conclusion: 'So the value is null.',
      },
    }),
  ])
  const [{messages}] = chat.mock.calls[0]
  expect(messages[0].content).toContain('"path": "src/a.ts", "line": 12, "endLine": 14, "quote": ')
  expect(messages[0].content).toContain(
    '"line" and "endLine" are the "L" numbers of the first and the last quoted line',
  )
})

test.each([
  {name: 'a number', line: 12, endLine: 14, lines: {first: 12, last: 14}},
  {name: 'digits as text', line: '12', endLine: ' 14 ', lines: {first: 12, last: 14}},
  {name: 'an "L" number', line: 'L12', endLine: 'l14', lines: {first: 12, last: 14}},
  {name: 'no end line', line: 12, endLine: undefined, lines: {first: 12, last: 12}},
  {name: 'an end line before the line', line: 12, endLine: 3, lines: {first: 12, last: 12}},
  {name: 'a malformed end line', line: 12, endLine: 'the end', lines: {first: 12, last: 12}},
  {name: 'no line', line: undefined, endLine: 14, lines: undefined},
  {name: 'line zero', line: 0, endLine: 14, lines: undefined},
  {name: 'a fraction', line: 1.5, endLine: 14, lines: undefined},
  {name: 'a line range as text', line: 'L12-L14', endLine: null, lines: undefined},
  {name: 'a value that cannot become text', line: [{toString: false}], lines: undefined},
])(
  'verifyFindings reads the line numbers of a quote from $name',
  async ({line, endLine, lines}) => {
    const {verified} = await verifyAfterReads({
      answer: {confirmed: true, proof: [{claim: 'It is null.', path: 'src/b.ts', line, endLine}]},
    })

    expect(verified.error).toBeUndefined()
    expect(verified.findings[0].proof?.quotes).toEqual([
      {claim: 'It is null.', file: {path: 'src/b.ts', lines}},
    ])
  },
)

test.each([
  {
    name: 'one known path ends with it',
    path: 'lib/b.ts',
    quote: {file: {path: 'src/lib/b.ts', lines: {first: 2, last: 2}}},
  },
  {name: 'two known paths end with it', path: 'b.ts', quote: {unresolvedPath: 'b.ts'}},
  {
    name: 'a known path only ends with its letters',
    path: 'ib/b.ts',
    quote: {unresolvedPath: 'ib/b.ts'},
  },
  {
    name: 'the check read no file at the path',
    path: 'src/gone.ts',
    quote: {unresolvedPath: 'src/gone.ts'},
  },
])('verifyFindings resolves a path of a quote only when $name', async ({path, quote}) => {
  const {verified} = await verifyAfterReads({
    answer: {confirmed: true, proof: [{claim: 'b.ts gives null.', path, line: 2}]},
    readPaths: ['src/lib/b.ts', 'src/b.ts', 'src/gone.ts'],
  })

  expect(verified.error).toBeUndefined()
  expect(verified.findings[0].proof?.quotes).toEqual([{claim: 'b.ts gives null.', ...quote}])
})

test('verifyFindings keeps the line numbers of a quote from the chunk file when the check read that file', async () => {
  const {verified} = await verifyAfterReads({
    answer: {confirmed: true, proof: [{quote: 'null', path: 'b.ts', line: 'L1'}]},
    readPaths: ['src/b.ts'],
    chunkPath: 'src/b.ts',
  })

  expect(verified.findings[0].proof?.quotes).toEqual([
    {quote: 'null', file: {path: 'src/b.ts', lines: {first: 1, last: 1}}},
  ])
})

test.each([
  {
    name: 'one item without a list',
    answer: {confirmed: true, proof: {claim: 'a.ts drops the value.', quote: 'drop()'}},
    proof: {quotes: [{claim: 'a.ts drops the value.', quote: 'drop()'}]},
  },
  {
    name: 'a conclusion and no proof',
    answer: {confirmed: true, conclusion: 'a.ts line 2 drops the value.'},
    proof: {quotes: [], conclusion: 'a.ts line 2 drops the value.'},
  },
  {
    name: 'a proof as one text and a conclusion',
    answer: {confirmed: true, proof: 'a.ts line 2 drops the value.', conclusion: 'So it breaks.'},
    proof: {quotes: [], conclusion: 'a.ts line 2 drops the value.\n\nSo it breaks.'},
  },
  {
    name: 'items and fields that are not usable',
    answer: {
      confirmed: true,
      proof: [
        'a.ts line 2',
        null,
        {path: 'src/a.ts', line: 2},
        {claim: '...', quote: ' '},
        {claim: ['It drops the value.'], quote: 'drop()', path: 7, line: {}, endLine: []},
        {claim: 'a.ts drops the value.', quote: '...', path: '...'},
      ],
      conclusion: {text: 'So it breaks.'},
    },
    proof: {quotes: [{quote: 'drop()'}, {claim: 'a.ts drops the value.'}]},
  },
])('verifyFindings takes an answer with $name', async ({answer, proof}) => {
  const verified = await verify([finding()], answering(JSON.stringify(answer)))

  expect(verified.error).toBeUndefined()
  expect(verified.findings).toEqual([finding({proof})])
})

test.each([
  {name: 'an empty list', answer: {confirmed: true, proof: []}},
  {
    name: 'only items without a claim and a quote',
    answer: {confirmed: true, proof: [{path: 'src/a.ts'}]},
  },
  {name: 'a placeholder conclusion', answer: {confirmed: true, proof: [], conclusion: '...'}},
  {name: 'no proof and no conclusion', answer: {confirmed: true}},
  {name: 'a rejection with no proof and no conclusion', answer: {confirmed: false}},
])('verifyFindings fails a check that answers with $name', async ({answer}) => {
  const verified = await verify([finding()], answering(JSON.stringify(answer)))

  expect(verified.findings).toEqual([finding({checked: false})])
  expect(verified).toMatchObject({error: 'Finding check 1 did not parse', retryable: false})
})

test.each([
  {name: 'the path of a quote', item: {claim: 'It drops the value.', path: 'a.ts'}, named: true},
  {name: 'the claim of a quote', item: {claim: 'a.ts drops the value.'}, named: true},
  {name: 'the quote', item: {quote: 'import "./a.ts"'}, named: true},
  {name: 'no text', item: {claim: 'It drops the value.', path: 'lib/c.ts'}, named: false},
])(
  'verifyFindings looks for the name of a file that the check saw in $name',
  async ({item, named}) => {
    const answer = {confirmed: true, proof: [item], conclusion: 'So it breaks.'}

    const verified = await verify([finding()], answering(JSON.stringify(answer)))

    expect(verified.findings[0].checked).toBe(named)
    expect(verified.error).toBe(
      named ? undefined : 'Finding check 1 gave a proof that names no file that it saw',
    )
  },
)

test('verifyFindings keeps a usable quote whatever else the answer holds', async () => {
  const quote = {claim: 'a.ts drops the value.', quote: 'drop(value)'}
  const otherValues = record({
    items: array(jsonValue()),
    conclusion: jsonValue(),
    path: jsonValue(),
    line: jsonValue(),
  })

  await assert(
    asyncProperty(otherValues, async ({items, conclusion, path, line}) => {
      const answer = {confirmed: true, proof: [{...quote, path, line}, ...items], conclusion}

      const verified = await verify([finding()], answering(JSON.stringify(answer)))

      expect(verified.error).toBeUndefined()
      expect(verified.findings[0].proof?.quotes[0]).toMatchObject(quote)
    }),
  )
})

test('verifyFindings reads a check answer that the model put under a key of its own, and logs the key', async () => {
  const log = vi.fn<LogWideEvent>()

  const verified = await verifyFindings({
    findings: [finding()],
    prompt: 'File: src/a.ts',
    chunkPath: 'src/a.ts',
    askModel: createToolLoop({chat: answering(JSON.stringify({input: CONFIRMED}))}),
    model: 'vendor/model',
    log,
  })

  expect(verified.error).toBeUndefined()
  expect(verified.findings[0].checked).toBe(true)
  expect(log).toHaveBeenCalledWith(
    expect.objectContaining({
      event: 'finding check',
      verdict: 'confirmed',
      answerWrapperKey: 'input',
    }),
  )
})

test.each([
  {name: 'an empty string', text: '{"input": ""}'},
  {name: 'two keys', text: JSON.stringify({input: CONFIRMED, note: 'done'})},
  {name: 'a field of the answer', text: JSON.stringify({conclusion: CONFIRMED})},
  {
    name: 'an inner value that is not an answer',
    text: String.raw`{"input": "{\"confirmed\": \"yes\"}"}`,
  },
])('verifyFindings does not unwrap a check answer with $name', async ({text}) => {
  const verified = await verify([finding()], answering(text))

  expect(verified).toMatchObject({error: 'Finding check 1 did not parse', retryable: false})
})

test.each([
  ['without tools', undefined, CHECK_ANSWER_SHAPE_WITHOUT_TOOLS],
  ['with tools', createReviewTools(helperSnapshot), CHECK_ANSWER_SHAPE_WITH_TOOLS],
])(
  'the check of a finding %s sends the answer shape of its instructions, and an answer in that shape confirms it',
  async (_name, tools, answerShape) => {
    const text = JSON.stringify({
      confirmed: true,
      proof: [
        {
          claim: 'Line 2 drops the value.',
          path: 'src/a.ts',
          line: 2,
          endLine: 2,
          quote: 'drop(value)',
        },
      ],
      conclusion: 'The value is lost.',
    })
    const askModel = vi.fn<AskModel>(async () => ({text, usage, reads: []}))

    const verified = await verifyFindings({
      findings: [finding()],
      prompt: 'File: src/a.ts',
      chunkPath: 'src/a.ts',
      askModel,
      model: 'vendor/model',
      tools,
    })

    expect(askModel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({answerShape}))
    expect(verified.findings[0]?.proof?.conclusion).toBe('The value is lost.')
  },
)
