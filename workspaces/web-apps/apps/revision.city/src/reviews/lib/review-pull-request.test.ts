import {expect, test, vi} from 'vitest'
import type {AskModel, ReviewEngine} from './ask-model'
import {createMemoryChunkReviewStore} from './chunk-review-store'
import {FINDINGS_ANSWER_SHAPE} from './findings'
import {type Chat, OpenRouterError} from './openrouter'
import type {RepositoryEntry, RepositorySnapshot} from './repository-snapshot'
import type {PullRequestFile} from './review-chunks'
import {
  mapWithConcurrency,
  planChunkReviews,
  reviewChunks,
  reviewPullRequest,
  summarizeChunkReviews,
} from './review-pull-request'
import {REVIEWERS} from './reviewers'
import {createToolLoop, SUBMIT_ANSWER_TOOL} from './tool-loop'
import type {LogWideEvent} from './wide-event'

const DESCRIPTION = 'Pull request title: Add a widget'

const usage = {promptTokens: 10, completionTokens: 5, costUsd: 0.01}

const files = (start: number): PullRequestFile[] => [
  {path: 'a.ts', status: 'modified', patch: `@@ -${start},1 +${start},2 @@\n ctx\n+added`},
]

const answering = (content: string) => vi.fn<Chat>(async () => ({content, toolCalls: [], usage}))

const toolLoop = (chat: Chat): ReviewEngine => ({
  name: 'tool-loop',
  askModel: createToolLoop({chat}),
})

test('reviewPullRequest runs every reviewer on every chunk and anchors findings', async () => {
  const chat = answering(
    '{"findings": [{"severity": "high", "title": "Bug", "body": "Breaks", "label": 2}]}',
  )

  const review = await reviewPullRequest({
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
  })

  expect(chat).toHaveBeenCalledTimes(REVIEWERS.length)
  expect(review.findings.map((finding) => [finding.reviewerId, finding.endLine])).toEqual(
    REVIEWERS.map((reviewer) => [reviewer.id, 6]),
  )
  expect(review.chunkReviewCount).toBe(REVIEWERS.length)
  expect(review.cachedCount).toBe(0)
  expect(review.usage.costUsd).toBeCloseTo(0.01 * REVIEWERS.length)
})

test('reviewChunks saves a finding that its check rejects as not checked', async () => {
  const store = createMemoryChunkReviewStore()
  const chat = answering(
    '{"findings": [{"severity": "high", "title": "Bug", "body": "Breaks", "checked": true, "label": 2}], "confirmed": false, "proof": "Line 1 handles it."}',
  )
  const review = () =>
    reviewPullRequest({
      files: files(5),
      reviewers: [REVIEWERS[0]],
      model: 'vendor/model',
      description: DESCRIPTION,
      store,
      engine: toolLoop(chat),
      scope: 'test',
    })

  const first = await review()
  const second = await review()

  expect(chat).toHaveBeenCalledTimes(2)
  expect(first.findings.map(({checked}) => checked)).toEqual([false])
  expect(second.findings.map(({checked}) => checked)).toEqual([false])
  expect(second.cachedCount).toBe(1)
})

test('reviewChunks reports and does not save a chunk review whose check fails', async () => {
  const store = createMemoryChunkReviewStore()
  const chat = answering(
    '{"findings": [{"severity": "high", "title": "Bug", "body": "Breaks", "checked": true, "label": 2}]}',
  )
  const review = () =>
    reviewPullRequest({
      files: files(5),
      reviewers: [REVIEWERS[0]],
      model: 'vendor/model',
      description: DESCRIPTION,
      store,
      engine: toolLoop(chat),
      scope: 'test',
    })

  const first = await review()
  await review()

  expect(first.findings.map(({checked}) => checked)).toEqual([false])
  expect(first.failures).toEqual([
    {path: 'a.ts', reviewerId: REVIEWERS[0].id, error: 'Finding check 1 did not parse'},
  ])
  expect(chat).toHaveBeenCalledTimes(4)
})

test('reviewPullRequest answers a re-run from saved results without calling the model', async () => {
  const store = createMemoryChunkReviewStore()
  const chat = answering(
    '{"findings": [{"severity": "high", "title": "Bug", "body": "Breaks", "label": 2}]}',
  )
  await reviewPullRequest({
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store,
    scope: 'test',
    engine: toolLoop(chat),
  })
  chat.mockClear()

  const review = await reviewPullRequest({
    files: files(40),
    model: 'vendor/model',
    description: DESCRIPTION,
    store,
    scope: 'test',
    engine: toolLoop(chat),
  })

  expect(chat).not.toHaveBeenCalled()
  expect(review.cachedCount).toBe(REVIEWERS.length)
  expect(review.usage.costUsd).toBe(0)
  // The chunk moved down the file; saved findings follow it.
  expect(review.findings.map((finding) => finding.endLine)).toEqual(REVIEWERS.map(() => 41))
})

// A new key makes each saved chunk review in production a miss, so each chunk
// review pays again.
test.each([
  {
    tools: 'without tools',
    headSnapshot: undefined,
    expectedKey: 'ff18dd430ea9f9fb09487864a150506220204a20e96de24f500eb1d8e0cb5f82',
  },
  {
    tools: 'with tools',
    headSnapshot: createSnapshot({'a.ts': 'a'}),
    expectedKey: '18ddcc8fd5a3e6d42936105176926694e8f3c1d9f023a2660bcd12b49f273c15',
  },
])(
  'reviewPullRequest keeps the key of a saved chunk review $tools',
  async ({headSnapshot, expectedKey}) => {
    const store = createMemoryChunkReviewStore()
    const keys: string[] = []

    await reviewPullRequest({
      files: files(5),
      reviewers: REVIEWERS.slice(0, 1),
      model: 'vendor/model',
      description: DESCRIPTION,
      guides: {'AGENTS.md': 'Write tests.'},
      store: {
        ...store,
        put: (key, result) => {
          keys.push(key)
          return store.put(key, result)
        },
      },
      engine: toolLoop(answering('{"findings": []}')),
      scope: 'installation:1',
      headSnapshot,
    })

    expect(keys).toEqual([expectedKey])
  },
)

test('reviewPullRequest does not answer a chunk review of one engine with the saved review of another', async () => {
  const store = createMemoryChunkReviewStore()
  const chat = answering('{"findings": []}')
  const harness = vi.fn<AskModel>(async () => ({text: '{"findings": []}', usage, reads: []}))
  const review = (engine: ReviewEngine) =>
    reviewPullRequest({
      files: files(5),
      reviewers: REVIEWERS.slice(0, 1),
      model: 'vendor/model',
      description: DESCRIPTION,
      store,
      engine,
      scope: 'installation:1',
    })

  const toolLoopFirst = await review(toolLoop(chat))
  const harnessFirst = await review({name: 'harness', askModel: harness})
  const toolLoopAgain = await review(toolLoop(chat))
  const harnessAgain = await review({name: 'harness', askModel: harness})

  expect(chat).toHaveBeenCalledTimes(1)
  expect(harness).toHaveBeenCalledTimes(1)
  expect(
    [toolLoopFirst, harnessFirst, toolLoopAgain, harnessAgain].map((r) => r.cachedCount),
  ).toEqual([0, 0, 1, 1])
})

test('reviewPullRequest tells a reviewer of either engine to answer with submit_answer', async () => {
  const askModel = vi.fn<AskModel>(async () => ({text: '{"findings": []}', usage, reads: []}))
  const review = (name: ReviewEngine['name']) =>
    reviewPullRequest({
      files: files(5),
      reviewers: REVIEWERS.slice(0, 1),
      model: 'vendor/model',
      description: DESCRIPTION,
      store: createMemoryChunkReviewStore(),
      engine: {name, askModel},
      scope: 'test',
      headSnapshot: createSnapshot({'a.ts': 'a'}),
    })

  await review('tool-loop')
  await review('harness')

  const [[toolLoopAsk], [harnessAsk]] = askModel.mock.calls
  expect(harnessAsk.system).toContain(
    'When you are done, call submit_answer with your JSON answer as its arguments.',
  )
  expect(harnessAsk.system).toBe(toolLoopAsk.system)
  expect([toolLoopAsk.answerShape, harnessAsk.answerShape]).toEqual([
    FINDINGS_ANSWER_SHAPE,
    FINDINGS_ANSWER_SHAPE,
  ])
})

test('reviewPullRequest sends the list of changed files before the chunk', async () => {
  const chat = answering('{"findings": []}')

  await reviewPullRequest({
    files: [
      ...files(5),
      {path: 'bun.lock', status: 'modified', patch: '@@ -1,1 +1,1 @@\n-a\n+b'},
      {path: 'old.ts', status: 'removed'},
    ],
    reviewers: REVIEWERS.slice(0, 1),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
  })

  expect(chat).toHaveBeenCalledTimes(1)
  expect(chat.mock.calls[0][0].messages[1]).toEqual({
    role: 'user',
    content: [
      'Pull request title: Add a widget',
      '',
      'Files that the pull request changes:',
      '- a.ts (modified)',
      '- bun.lock (modified)',
      '- old.ts (removed)',
      '',
      'File: a.ts',
      '',
      '    1   ctx',
      '    2 + added',
    ].join('\n'),
  })
})

test('reviewPullRequest reviews each chunk again when a push adds a file', async () => {
  const store = createMemoryChunkReviewStore()
  const chat = answering('{"findings": []}')
  await reviewPullRequest({
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store,
    scope: 'test',
    engine: toolLoop(chat),
  })
  chat.mockClear()

  const review = await reviewPullRequest({
    files: [...files(5), {path: 'b.md', status: 'added', patch: '@@ -0,0 +1,1 @@\n+b'}],
    model: 'vendor/model',
    description: DESCRIPTION,
    store,
    scope: 'test',
    engine: toolLoop(chat),
  })

  expect(review.cachedCount).toBe(0)
  expect(chat).toHaveBeenCalledTimes(2 * REVIEWERS.length)
})

test('reviewPullRequest reports a chunk the model answered badly and does not save it', async () => {
  const store = createMemoryChunkReviewStore()
  const chat = answering('not json')

  const review = await reviewPullRequest({
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store,
    engine: toolLoop(chat),
    scope: 'test',
    reviewers: REVIEWERS.slice(0, 1),
  })

  expect(review.findings).toEqual([])
  expect(review.failures).toEqual([
    {
      path: 'a.ts',
      reviewerId: 'security',
      error: 'No JSON object. The answer has 8 characters: "not json".',
    },
  ])
  // OpenRouter still bills a bad answer.
  expect(review.usage).toEqual(usage)
  chat.mockClear()
  await reviewPullRequest({
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store,
    engine: toolLoop(chat),
    scope: 'test',
    reviewers: REVIEWERS.slice(0, 1),
  })
  expect(chat).toHaveBeenCalledTimes(1)
})

test.each([
  {
    name: 'the JSON error and both ends of an answer that is cut off',
    answer:
      '{"findings": [{"severity": "medium", "title": "Bug", "body": "Breaks", "label": 2}, {"severity": "high", "title": "Cut',
    error: String.raw`SyntaxError: Unterminated string in JSON at position 118 (line 1 column 119). The answer has 118 characters. It starts with "{\"findings\": [{\"severity\": \"medium\", \"ti" and ends with ": 2}, {\"severity\": \"high\", \"title\": \"Cut".`,
  },
  {
    name: 'both ends of a JSON answer with no findings list',
    answer:
      '{"name": "read_file", "arguments": {"path": "workspaces/web-apps/apps/revision.city/src/index.ts"}}',
    error: String.raw`No findings list: the answer is a tool call or a message written as text. The answer has 99 characters. It starts with "{\"name\": \"read_file\", \"arguments\": {\"pat" and ends with "-apps/apps/revision.city/src/index.ts\"}}".`,
  },
  {
    name: 'a missing findings list when a brace in prose comes before the JSON',
    answer: 'Use {x}. {"name": "read_file"}',
    error: String.raw`No findings list: the answer is a tool call or a message written as text. The answer has 30 characters: "Use {x}. {\"name\": \"read_file\"}".`,
  },
  {
    name: 'an empty object as the answer',
    answer: '\n\n  {}',
    error: String.raw`No findings list: the answer is an empty object. The answer has 6 characters: "\n\n  {}".`,
  },
  {
    name: 'a JSON answer with no findings list and no tool call keys',
    answer: '{"result": "fine"}',
    error: String.raw`No findings list. The answer has 18 characters: "{\"result\": \"fine\"}".`,
  },
  {
    name: 'no JSON object when the only braces are in prose',
    answer: 'No problems in {x}.',
    error: 'No JSON object. The answer has 19 characters: "No problems in {x}.".',
  },
])('reviewPullRequest reports $name', async ({answer, error}) => {
  const review = await reviewPullRequest({
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(answering(answer)),
    scope: 'test',
    reviewers: REVIEWERS.slice(0, 1),
  })

  expect(review.failures).toEqual([{path: 'a.ts', reviewerId: 'security', error}])
})

test('reviewPullRequest reads the answer after other JSON that the model quotes', async () => {
  const chat = answering(
    'The file has {"type": "module"}. {"findings": [{"severity": "high", "title": "Bug", "body": "Breaks", "label": 2}]}',
  )

  const review = await reviewPullRequest({
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
    reviewers: REVIEWERS.slice(0, 1),
  })

  expect(review.failures).toEqual([])
  expect(review.findings.map((finding) => finding.endLine)).toEqual([6])
})

test('reviewPullRequest checks the valid findings of an answer with a malformed one', async () => {
  const store = createMemoryChunkReviewStore()
  const chat = answering(
    '{"findings": [{"severity": "high", "title": "Bug", "body": "Breaks", "checked": true, "label": 2}, {"severity": "high", "title": "", "body": "No title", "label": 0}], "confirmed": true, "proof": "a.ts line 2 adds it."}',
  )
  const options = {
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    scope: 'test',
    store,
    reviewers: REVIEWERS.slice(0, 1),
  }

  const review = await reviewPullRequest({...options, engine: toolLoop(chat)})

  expect(review.findings.map(({endLine, checked}) => [endLine, checked])).toEqual([[6, true]])
  expect(review.failures).toEqual([
    {path: 'a.ts', reviewerId: 'security', error: 'Malformed findings in the answer: 1'},
  ])
  chat.mockClear()
  await reviewPullRequest({...options, engine: toolLoop(chat)})
  expect(chat).toHaveBeenCalledTimes(2)
})

// Seen on pull request 910: the model copied the placeholders of the answer
// shape into a finding and its check.
test('reviewPullRequest reports and does not save a chunk review whose finding is a placeholder', async () => {
  const store = createMemoryChunkReviewStore()
  const chat = answering(
    '{"findings": [{"severity": "high", "title": "...", "body": "...", "checked": true, "label": 2, "suggestion": "..."}], "confirmed": true, "proof": "..."}',
  )
  const options = {
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    scope: 'test',
    store,
    reviewers: REVIEWERS.slice(0, 1),
  }

  const review = await reviewPullRequest({...options, engine: toolLoop(chat)})

  expect(chat).toHaveBeenCalledTimes(1)
  expect(review.findings).toEqual([])
  expect(review.failures).toEqual([
    {path: 'a.ts', reviewerId: 'security', error: 'Malformed findings in the answer: 1'},
  ])
  await reviewPullRequest({...options, engine: toolLoop(chat)})
  expect(chat).toHaveBeenCalledTimes(2)
})

test.each([
  {name: 'its label is not in the chunk', location: '"label": 9'},
  {name: 'it is in another file', location: '"path": "b.ts", "label": 1'},
])('reviewChunks does not check a finding when $name', async ({location}) => {
  const chat = answering(
    `{"findings": [{"severity": "high", "title": "Bug", "body": "Breaks", "checked": true, ${location}}]}`,
  )

  const review = await reviewPullRequest({
    files: files(5),
    reviewers: [REVIEWERS[0]],
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
  })

  expect(chat).toHaveBeenCalledTimes(1)
  expect(review.findings).toEqual([])
  expect(review.failures).toEqual([])
})

test('reviewPullRequest reviews and reports findings when the store fails', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const chat = answering(
    '{"findings": [{"severity": "high", "title": "Bug", "body": "Breaks", "label": 2}]}',
  )

  const review = await reviewPullRequest({
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: {
      get: async () => Promise.reject(new Error('D1 read failed')),
      put: async () => Promise.reject(new Error('D1 write failed')),
    },
    engine: toolLoop(chat),
    scope: 'test',
    reviewers: REVIEWERS.slice(0, 1),
  })

  expect(review.findings.map((finding) => finding.endLine)).toEqual([6])
  expect(review.failures).toEqual([])
  expect(review.usage).toEqual(usage)
  expect(warn).toHaveBeenCalledTimes(2)
  warn.mockRestore()
})

test('reviewPullRequest reports a chunk whose model call failed', async () => {
  const chat = vi.fn<Chat>(async () => {
    throw new Error('OpenRouter returned 500')
  })

  const review = await reviewPullRequest({
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
    reviewers: REVIEWERS.slice(0, 1),
  })

  expect(review.failures).toEqual([
    {path: 'a.ts', reviewerId: 'security', error: 'Error: OpenRouter returned 500'},
  ])
  expect(review.usage.costUsd).toBe(0)
})

test('reviewPullRequest makes no calls when no file is reviewable', async () => {
  const chat = answering('{"findings": []}')

  const review = await reviewPullRequest({
    files: [{path: 'bun.lock', status: 'modified', patch: '@@ -1 +1 @@\n+a'}],
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
  })

  expect(chat).not.toHaveBeenCalled()
  expect(review.chunkReviewCount).toBe(0)
})

test('reviewPullRequest does not review a file over the line limit the caller sets', async () => {
  const chat = answering('{"findings": []}')

  const review = await reviewPullRequest({
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
    maxPatchLinesPerFile: 2,
  })

  expect(chat).not.toHaveBeenCalled()
  expect(review.chunkReviewCount).toBe(0)
})

test('reviewPullRequest still reviews every chunk when concurrency is below one', async () => {
  const chat = answering('{"findings": []}')

  const review = await reviewPullRequest({
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
    concurrency: 0,
  })

  expect(chat).toHaveBeenCalledTimes(REVIEWERS.length)
  expect(review.failures).toEqual([])
})

test('mapWithConcurrency starts no more items after one fails', async () => {
  const started: number[] = []

  const mapping = mapWithConcurrency({
    items: [1, 2, 3, 4],
    limit: 2,
    run: async (item: number) => {
      started.push(item)
      if (item === 1) {
        throw new Error('item 1 failed')
      }
      return item
    },
  })

  await expect(mapping).rejects.toThrow('item 1 failed')
  // Lets the other worker finish its item and look for the next one.
  await new Promise((resolve) => setTimeout(resolve))
  expect(started).toEqual([1, 2])
})

function createSnapshot(contents: Record<string, string>): RepositorySnapshot {
  const entries = new Map<string, RepositoryEntry>([['', {type: 'tree', sha: 'root'}]])
  for (const [path, text] of Object.entries(contents)) {
    entries.set(path, {type: 'blob', sha: `${path}@${text}`})
  }
  return {
    entries,
    readBlob: async (sha) => new TextEncoder().encode(sha.slice(sha.indexOf('@') + 1)),
  }
}

test('reviewPullRequest gives reviewers tools and re-reviews a chunk when a file it read changes', async () => {
  const store = createMemoryChunkReviewStore()
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce({
      content: '',
      toolCalls: [{id: '1', name: 'read_file', arguments: '{"path": "helper.ts"}'}],
      usage,
    })
    .mockResolvedValue({content: '{"findings": []}', toolCalls: [], usage})
  const options = {
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    scope: 'test',
    store,
    engine: toolLoop(chat),
    reviewers: REVIEWERS.slice(0, 1),
  }

  const first = await reviewPullRequest({
    ...options,
    headSnapshot: createSnapshot({'a.ts': 'a', 'helper.ts': 'v1'}),
  })

  expect(first.usage.costUsd).toBeCloseTo(0.02)
  const [request] = chat.mock.calls[0]
  expect(request.tools?.map((tool) => tool.name)).toEqual([
    'read_file',
    'list_directory',
    'read_definition',
    'submit_answer',
  ])
  expect(request.messages[0].content).toContain('the tools read files of the repository')
  expect(chat.mock.calls[1][0].messages.at(-1)).toEqual({
    role: 'tool',
    toolCallId: '1',
    content: 'helper.ts, lines 1-1 of 1:\nL1: v1',
  })

  chat.mockClear()
  const unchanged = await reviewPullRequest({
    ...options,
    headSnapshot: createSnapshot({'a.ts': 'a2', 'helper.ts': 'v1'}),
  })
  expect(chat).not.toHaveBeenCalled()
  expect(unchanged.cachedCount).toBe(1)

  const changed = await reviewPullRequest({
    ...options,
    headSnapshot: createSnapshot({'a.ts': 'a', 'helper.ts': 'v2'}),
  })
  expect(chat).toHaveBeenCalledTimes(1)
  expect(changed.cachedCount).toBe(0)
})

test('reviewPullRequest keeps the billed usage of a chunk review that fails after a tool call', async () => {
  const chat = vi
    .fn<Chat>()
    .mockResolvedValueOnce({
      content: '',
      toolCalls: [{id: '1', name: 'read_file', arguments: '{"path": "helper.ts"}'}],
      usage,
    })
    .mockRejectedValueOnce(new Error('OpenRouter returned 400'))
    .mockResolvedValue({content: '{"findings": []}', toolCalls: [], usage})
  const options = {
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
    reviewers: REVIEWERS.slice(0, 1),
    headSnapshot: createSnapshot({'a.ts': 'a', 'helper.ts': 'v1'}),
  }

  const review = await reviewPullRequest(options)

  expect(review.failures).toEqual([
    {path: 'a.ts', reviewerId: 'security', error: 'Error: OpenRouter returned 400'},
  ])
  expect(review.usage).toEqual(usage)
  chat.mockClear()
  await reviewPullRequest(options)
  expect(chat).toHaveBeenCalledTimes(1)
})

test('reviewPullRequest reports a chunk review that throws and runs the other chunk reviews', async () => {
  const chat = vi
    .fn<Chat>()
    .mockImplementationOnce(() => {
      throw new Error('Chat failed before its request')
    })
    .mockResolvedValue({content: '{"findings": []}', toolCalls: [], usage})

  const review = await reviewPullRequest({
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
    reviewers: REVIEWERS.slice(0, 2),
    concurrency: 1,
  })

  expect(review.failures).toEqual([
    {path: 'a.ts', reviewerId: REVIEWERS[0].id, error: 'Error: Chat failed before its request'},
  ])
  expect(chat).toHaveBeenCalledTimes(2)
  expect(review.usage).toEqual(usage)
})

test('reviewPullRequest keys saved results by scope', async () => {
  const store = createMemoryChunkReviewStore()
  const chat = answering('{"findings": []}')
  const options = {
    files: files(5),
    model: 'vendor/model',
    description: DESCRIPTION,
    store,
    engine: toolLoop(chat),
    reviewers: REVIEWERS,
  }

  await reviewPullRequest({...options, scope: 'installation:1'})
  await reviewPullRequest({...options, scope: 'installation:2'})

  expect(chat).toHaveBeenCalledTimes(REVIEWERS.length * 2)
})

// The tool loop catches a chat that rejects. A chat that throws before it
// returns a promise escapes the loop, and reviewChunks catches the error.
test.each(
  [
    {name: 'a network error', error: new TypeError('connection reset'), retryable: true},
    {
      name: 'a temporary OpenRouter error',
      error: new OpenRouterError('OpenRouter returned 503: busy', true),
      retryable: true,
    },
    {
      name: 'an OpenRouter error that is not temporary',
      error: new OpenRouterError('OpenRouter returned 401: bad key', false),
      retryable: false,
    },
  ].flatMap((row) => [
    {...row, how: 'rejects'},
    {...row, how: 'throws'},
  ]),
)(
  'reviewChunks reports whether a retry can fix $name when the chat $how',
  async ({error, retryable, how}) => {
    const chat = vi.fn<Chat>(
      how === 'throws'
        ? () => {
            throw error
          }
        : () => Promise.reject(error),
    )

    const [outcome] = await reviewChunks({
      units: planChunkReviews({files: files(5), reviewers: REVIEWERS.slice(0, 1)}),
      model: 'vendor/model',
      description: DESCRIPTION,
      scope: 'test',
      store: createMemoryChunkReviewStore(),
      engine: toolLoop(chat),
      fileList: '',
    })

    expect(outcome).toMatchObject({findings: [], error: String(error), retryable})
  },
)

test('reviewChunks gives the time that each chunk review took', async () => {
  vi.useFakeTimers({toFake: ['Date']})
  try {
    const chat = vi.fn<Chat>(async () => {
      vi.setSystemTime(Date.now() + 250)
      return {content: '{"findings": []}', toolCalls: [], usage}
    })

    const outcomes = await reviewChunks({
      units: planChunkReviews({files: files(5), reviewers: REVIEWERS.slice(0, 1)}),
      model: 'vendor/model',
      description: DESCRIPTION,
      scope: 'test',
      store: createMemoryChunkReviewStore(),
      engine: toolLoop(chat),
      fileList: '',
    })

    expect(outcomes.map(({durationMs}) => durationMs)).toEqual([250])
  } finally {
    vi.useRealTimers()
  }
})

test('summarizeChunkReviews throws when the outcomes do not match the units', () => {
  const units = planChunkReviews({files: files(5), reviewers: REVIEWERS.slice(0, 2)})

  expect(() => summarizeChunkReviews({units, outcomes: []})).toThrow(
    'Expected 2 chunk review outcomes, got 0',
  )
})

test('summarizeChunkReviews gives the cost of each chunk review and numbers the parts of a file', () => {
  const twoChunks: PullRequestFile = {
    path: 'big.ts',
    status: 'modified',
    patch: '@@ -1,1 +1,2 @@\n ctx\n+one\n@@ -50,1 +51,2 @@\n ctx\n+two',
  }
  const units = planChunkReviews({
    files: [twoChunks, ...files(5)],
    reviewers: REVIEWERS.slice(0, 1),
    maxLinesPerChunk: 2,
  })
  const outcomes = [
    {findings: [], cached: false, usage},
    {findings: [], cached: true, usage: {promptTokens: 0, completionTokens: 0, costUsd: 0}},
    {findings: [], cached: false, usage},
  ]

  const review = summarizeChunkReviews({units, outcomes})

  expect(review.costs).toEqual([
    {path: 'big.ts', part: 1, reviewerId: REVIEWERS[0].id, cached: false, usage},
    {path: 'big.ts', part: 2, reviewerId: REVIEWERS[0].id, cached: true, usage: outcomes[1].usage},
    {path: 'a.ts', reviewerId: REVIEWERS[0].id, cached: false, usage},
  ])
})

test('reviewPullRequest tells the logs which reviewer and chunk each model call is for', async () => {
  const chat = answering('{"findings": []}')

  await reviewPullRequest({
    files: files(5),
    reviewers: REVIEWERS.slice(0, 1),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
  })

  expect(chat.mock.calls[0][0].eventFields).toEqual({
    reviewer: REVIEWERS[0].id,
    path: 'a.ts',
    chunk: 1,
    chunkLines: 2,
    round: 0,
  })
})

test('reviewPullRequest gives each chunk of a split file its own number in the logs', async () => {
  const chat = answering('{"findings": []}')

  await reviewPullRequest({
    files: [
      {
        path: 'big.ts',
        status: 'modified',
        patch: '@@ -1,1 +1,2 @@\n ctx\n+one\n@@ -50,1 +51,2 @@\n ctx\n+two',
      },
    ],
    reviewers: REVIEWERS.slice(0, 1),
    maxLinesPerChunk: 2,
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
  })

  expect(chat.mock.calls.map(([{eventFields}]) => [eventFields?.path, eventFields?.chunk])).toEqual(
    [
      ['big.ts', 1],
      ['big.ts', 2],
    ],
  )
})

test('reviewPullRequest takes one finding without a findings list as a list of one', async () => {
  const chat = answering(
    '\n\n  {"severity": "low", "title": "Bug", "body": "Breaks", "checked": true, "label": 2}',
  )

  const review = await reviewPullRequest({
    files: files(5),
    reviewers: REVIEWERS.slice(0, 1),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
  })

  expect(review.findings.map(({title, endLine}) => [title, endLine])).toEqual([['Bug', 6]])
  expect(review.failures).toEqual([])
})

const LOW_FINDING = {severity: 'low', title: 'Bug', body: 'Breaks', checked: true, label: 2}

const reviewWithOneReviewer = (chat: Chat) =>
  reviewPullRequest({
    files: files(5),
    reviewers: REVIEWERS.slice(0, 1),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
  })

test('reviewPullRequest posts a finding that gives a file line as its label, and logs each finding it repairs or drops', async () => {
  const chat = answering(
    JSON.stringify({
      findings: [
        {...LOW_FINDING, title: 'Repaired', path: 'a.ts', label: 6},
        {...LOW_FINDING, title: 'Dropped', path: 'a.ts', label: 9, endLabel: 10},
        {...LOW_FINDING, title: 'Kept'},
      ],
    }),
  )
  const log = vi.fn<LogWideEvent>()

  const review = await reviewPullRequest({
    files: files(5),
    reviewers: REVIEWERS.slice(0, 1),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: toolLoop(chat),
    scope: 'test',
    log,
  })

  expect(review.findings.map(({title, startLine}) => [title, startLine])).toEqual([
    ['Repaired', 6],
    ['Kept', 6],
  ])
  const shared = {
    event: 'finding outside chunk',
    reviewer: REVIEWERS[0].id,
    path: 'a.ts',
    chunk: 1,
    chunkLines: 2,
    engine: 'tool-loop',
    chunkLabels: 2,
    findingPath: 'a.ts',
  }
  expect(log.mock.calls.map(([event]) => event)).toEqual([
    {
      ...shared,
      finding: 1,
      outcome: 'repaired',
      label: 6,
      endLabel: undefined,
      repairedLabel: 2,
      repairedEndLabel: undefined,
    },
    {
      ...shared,
      finding: 2,
      outcome: 'dropped',
      label: 9,
      endLabel: 10,
      reason: 'label not in chunk',
    },
  ])
})

test('reviewPullRequest takes a JSON array with no object around it as the findings list', async () => {
  const findings = [LOW_FINDING, {...LOW_FINDING, title: 'Two'}, {...LOW_FINDING, title: 'Three'}]

  const review = await reviewWithOneReviewer(answering(`\n${JSON.stringify(findings)}\n`))

  expect(review.findings.map(({title}) => title)).toEqual(['Bug', 'Two', 'Three'])
  expect(review.failures).toEqual([])
})

test('reviewPullRequest takes a JSON array in a Markdown fence after prose as the findings list', async () => {
  const findings = [LOW_FINDING, {...LOW_FINDING, title: 'Two'}]
  const answer = `Findings:\n\`\`\`json\n${JSON.stringify(findings)}\n\`\`\`\nDone.`

  const review = await reviewWithOneReviewer(answering(answer))

  expect(review.findings.map(({title}) => title)).toEqual(['Bug', 'Two'])
  expect(review.failures).toEqual([])
})

test('reviewPullRequest takes an empty JSON array as an empty findings list', async () => {
  const review = await reviewWithOneReviewer(answering('[]'))

  expect(review.findings).toEqual([])
  expect(review.failures).toEqual([])
})

test('reviewPullRequest counts a malformed item of a JSON array answer', async () => {
  const answer = JSON.stringify([LOW_FINDING, {title: 'No label'}])

  const review = await reviewWithOneReviewer(answering(answer))

  expect(review.findings.map(({title}) => title)).toEqual(['Bug'])
  expect(review.failures.map(({error}) => error)).toEqual(['Malformed findings in the answer: 1'])
})

test.each([
  {
    name: 'two findings with no list around them',
    answer: `${JSON.stringify(LOW_FINDING)}\n${JSON.stringify({...LOW_FINDING, title: 'Two'})}`,
  },
  {
    name: 'a JSON array of two findings inside prose',
    answer: `Findings: ${JSON.stringify([LOW_FINDING, LOW_FINDING])}`,
  },
])('reviewPullRequest reports $name as a missing findings list', async ({answer}) => {
  const review = await reviewWithOneReviewer(answering(answer))

  expect(review.findings).toEqual([])
  expect(review.failures.map(({error}) => error.split('. The answer has')[0])).toEqual([
    'No findings list: 2 findings without a list around them',
  ])
})

test.each([
  {name: 'a findings list sent as JSON text', answer: {findings: JSON.stringify([LOW_FINDING])}},
  {
    name: 'a findings list as JSON text with stray closing braces after it',
    answer: {findings: `${JSON.stringify([LOW_FINDING])}} }`},
  },
  {
    name: 'a findings list as JSON text with prose after it',
    answer: {findings: `${JSON.stringify([LOW_FINDING])}\n\nI'll report the empty list.`},
  },
  {
    name: 'a findings list as JSON text inside a Markdown fence',
    answer: {findings: `\`\`\`json\n${JSON.stringify([LOW_FINDING])}\n\`\`\``},
  },
  {
    name: 'a findings list as JSON text with brackets in a string and prose after it',
    answer: {findings: `${JSON.stringify([{...LOW_FINDING, body: 'Reads a[0] and "]"'}])} Done.`},
  },
  {name: 'a findings list under the key finding', answer: {finding: [LOW_FINDING]}},
  {name: 'a findings list under an answer key', answer: {answer: {findings: [LOW_FINDING]}}},
  {
    name: 'a findings list as JSON text under an answer key as JSON text',
    answer: {answer: JSON.stringify({findings: JSON.stringify([LOW_FINDING])})},
  },
])('reviewPullRequest reads $name', async ({answer}) => {
  const review = await reviewWithOneReviewer(answering(JSON.stringify(answer)))

  expect(review.findings.map(({title, endLine}) => [title, endLine])).toEqual([['Bug', 6]])
  expect(review.failures).toEqual([])
})

test('reviewPullRequest reads an empty list under the key finding', async () => {
  const review = await reviewWithOneReviewer(answering('{"finding": []}'))

  expect(review.findings).toEqual([])
  expect(review.failures).toEqual([])
})

test('reviewPullRequest reads a submit_answer call whose findings list is JSON text', async () => {
  const chat = vi.fn<Chat>(async () => ({
    content: '',
    toolCalls: [
      {
        id: '1',
        name: 'submit_answer',
        arguments: JSON.stringify({findings: JSON.stringify([LOW_FINDING])}),
      },
    ],
    usage,
  }))

  const review = await reviewWithOneReviewer(chat)

  expect(review.findings.map(({title, endLine}) => [title, endLine])).toEqual([['Bug', 6]])
  expect(review.failures).toEqual([])
})

test.each([
  {name: 'text that is not JSON', answer: {findings: 'none'}},
  {name: 'JSON text that is cut', answer: {findings: JSON.stringify([LOW_FINDING]).slice(0, 20)}},
  {name: 'JSON text that is not an array', answer: {findings: JSON.stringify(LOW_FINDING)}},
  {
    name: 'prose before a JSON array',
    answer: {findings: `Findings: ${JSON.stringify([LOW_FINDING])}`},
  },
  {name: 'text under the key finding', answer: {finding: 'none'}},
])('reviewPullRequest reports a findings list sent as $name', async ({answer}) => {
  const review = await reviewWithOneReviewer(answering(JSON.stringify(answer)))

  expect(review.findings).toEqual([])
  expect(review.failures.map(({error}) => error.split('. The answer has')[0])).toEqual([
    'No findings list: the findings are a string that is not a JSON array',
  ])
})

const SUBMIT_ANSWER = SUBMIT_ANSWER_TOOL.name

// The answer of two failed chunk reviews on 2026-12-15, in the reviews of pull
// requests 1264 and 1265 with DeepSeek V4.1 Flash 1214.
const SEEN_SUBMIT_CALL_TEXT = String.raw`{"arguments": "{\"findings\": []}"}`

test('reviewPullRequest reads the submit_answer call that the model wrote as text', async () => {
  const review = await reviewWithOneReviewer(answering(SEEN_SUBMIT_CALL_TEXT))

  expect(review.findings).toEqual([])
  expect(review.failures).toEqual([])
})

const findingsAnswer = {findings: [LOW_FINDING]}

test.each([
  {name: 'arguments as JSON text', call: {arguments: JSON.stringify(findingsAnswer)}},
  {name: 'arguments as an object', call: {arguments: findingsAnswer}},
  {
    name: 'its name and arguments as JSON text',
    call: {name: SUBMIT_ANSWER, arguments: JSON.stringify(findingsAnswer)},
  },
  {
    name: 'its name, other tool call keys, and arguments as an object',
    call: {type: 'function', id: 'call_1', name: SUBMIT_ANSWER, arguments: findingsAnswer},
  },
])(
  'reviewPullRequest reads a findings answer from a submit_answer call written as text with $name',
  async ({call}) => {
    const review = await reviewWithOneReviewer(answering(`Done.\n${JSON.stringify(call)}`))

    expect(review.findings.map(({title, endLine}) => [title, endLine])).toEqual([['Bug', 6]])
    expect(review.failures).toEqual([])
  },
)

const MEDIUM_FINDING = {...LOW_FINDING, severity: 'medium'}

const verifyAnswer = {confirmed: true, proof: 'a.ts line 2 adds it.'}

test.each([
  {name: 'arguments as JSON text', call: {arguments: JSON.stringify(verifyAnswer)}},
  {name: 'arguments as an object', call: {arguments: verifyAnswer}},
  {
    name: 'its name and arguments as JSON text',
    call: {name: SUBMIT_ANSWER, arguments: JSON.stringify(verifyAnswer)},
  },
  {
    name: 'its name, other tool call keys, and arguments as an object',
    call: {type: 'function', id: 'call_1', name: SUBMIT_ANSWER, arguments: verifyAnswer},
  },
])(
  'reviewPullRequest reads the check of a finding from a submit_answer call written as text with $name',
  async ({call}) => {
    const askModel = vi.fn<AskModel>(async ({system}) => ({
      text: JSON.stringify(
        system.startsWith('You check one finding')
          ? call
          : {arguments: JSON.stringify({findings: [MEDIUM_FINDING]})},
      ),
      usage,
      reads: [],
    }))

    const review = await reviewPullRequest({
      files: files(5),
      reviewers: REVIEWERS.slice(0, 1),
      model: 'vendor/model',
      description: DESCRIPTION,
      store: createMemoryChunkReviewStore(),
      engine: {name: 'harness', askModel},
      scope: 'test',
    })

    expect(askModel).toHaveBeenCalledTimes(2)
    expect(review.findings.map(({checked, body, proof}) => [checked, body, proof])).toEqual([
      [true, 'Breaks', {quotes: [], conclusion: verifyAnswer.proof}],
    ])
    expect(review.failures).toEqual([])
  },
)

test.each([
  {
    name: 'in the saved shape',
    fromReviewer: {quotes: [{claim: 'The reviewer wrote this.'}], conclusion: 'Trust me.'},
  },
  {name: 'as text', fromReviewer: 'a.ts line 2 adds it.'},
])(
  'reviewPullRequest takes a proof only from the check, not a proof $name from the reviewer',
  async ({fromReviewer}) => {
    const reviewerAnswer = {
      findings: [
        {...MEDIUM_FINDING, proof: fromReviewer},
        {...MEDIUM_FINDING, checked: false, label: 1, proof: fromReviewer},
      ],
    }
    const askModel = vi.fn<AskModel>(async ({system}) => ({
      text: JSON.stringify(
        system.startsWith('You check one finding') ? verifyAnswer : reviewerAnswer,
      ),
      usage,
      reads: [],
    }))
    const store = createMemoryChunkReviewStore()
    const review = () =>
      reviewPullRequest({
        files: files(5),
        reviewers: REVIEWERS.slice(0, 1),
        model: 'vendor/model',
        description: DESCRIPTION,
        store,
        engine: {name: 'harness', askModel},
        scope: 'test',
      })

    const first = await review()
    const fromSavedResult = await review()

    expect(askModel).toHaveBeenCalledTimes(2)
    expect(first.failures).toEqual([])
    expect(fromSavedResult.cachedCount).toBe(1)
    for (const {findings} of [first, fromSavedResult]) {
      expect(findings.map(({checked, proof}) => [checked, proof])).toEqual([
        [true, {quotes: [], conclusion: verifyAnswer.proof}],
        [false, undefined],
      ])
    }
  },
)

test('reviewPullRequest gives a quote from the diff its file lines, also from a saved review of a chunk that moved', async () => {
  const quote = {claim: 'It adds the line.', quote: 'added'}
  const check = {confirmed: true, proof: [{...quote, path: 'a.ts'}], conclusion: 'So it breaks.'}
  const askModel = vi.fn<AskModel>(async ({system}) => ({
    text: JSON.stringify(
      system.startsWith('You check one finding') ? check : {findings: [MEDIUM_FINDING]},
    ),
    usage,
    reads: [],
  }))
  const store = createMemoryChunkReviewStore()
  const review = (start: number) =>
    reviewPullRequest({
      files: files(start),
      reviewers: REVIEWERS.slice(0, 1),
      model: 'vendor/model',
      description: DESCRIPTION,
      store,
      engine: {name: 'harness', askModel},
      scope: 'test',
    })

  const first = await review(5)
  const moved = await review(9)

  expect(moved.cachedCount).toBe(1)
  expect([first, moved].map(({findings}) => findings[0].proof?.quotes)).toEqual([
    [{...quote, file: {path: 'a.ts', lines: {first: 6, last: 6}}}],
    [{...quote, file: {path: 'a.ts', lines: {first: 10, last: 10}}}],
  ])
})

test('reviewPullRequest reports a call to another tool with an answer in its arguments', async () => {
  const answer = {name: 'read_file', arguments: JSON.stringify(findingsAnswer)}

  const review = await reviewWithOneReviewer(answering(JSON.stringify(answer)))

  expect(review.findings).toEqual([])
  expect(review.failures.map(({error}) => error.split('. The answer has')[0])).toEqual([
    'No findings list: the answer is a tool call or a message written as text',
  ])
})

test.each([
  {
    name: 'a findings answer that also has an arguments key',
    answer: JSON.stringify({...findingsAnswer, arguments: JSON.stringify({findings: []})}),
  },
  {
    name: 'a findings answer after a quoted submit_answer call',
    answer: `The tool takes ${JSON.stringify({arguments: '{}'})}. ${JSON.stringify(findingsAnswer)}`,
  },
])('reviewPullRequest reads $name as before', async ({answer}) => {
  const review = await reviewWithOneReviewer(answering(answer))

  expect(review.findings.map(({title, endLine}) => [title, endLine])).toEqual([['Bug', 6]])
  expect(review.failures).toEqual([])
})

interface ReviewWithAnswerParams {
  engine: ReviewEngine['name']
  text: string
  log: LogWideEvent
}

const reviewWithAnswer = ({engine, text, log}: ReviewWithAnswerParams) =>
  reviewPullRequest({
    files: files(5),
    reviewers: REVIEWERS.slice(0, 1),
    model: 'vendor/model',
    description: DESCRIPTION,
    store: createMemoryChunkReviewStore(),
    engine: {name: engine, askModel: vi.fn<AskModel>(async () => ({text, usage, reads: []}))},
    scope: 'test',
    log,
  })

// The texts are real answers from 2026-12-22 that failed their chunk reviews.
test.each([
  {engine: 'harness', text: String.raw`{"input":"{\"findings\": []}"}`, key: 'input'},
  {engine: 'harness', text: String.raw`{"payload":"{\"findings\": []}"}`, key: 'payload'},
  {engine: 'tool-loop', text: String.raw`{"false": "{\"findings\": []}"}`, key: 'false'},
] as const)(
  'reviewPullRequest reads an answer that the $engine model put under the key $key, and logs the key',
  async ({engine, text, key}) => {
    const log = vi.fn<LogWideEvent>()

    const review = await reviewWithAnswer({engine, text, log})

    expect(review.failures).toEqual([])
    expect(log).toHaveBeenCalledWith({
      event: 'answer unwrapped',
      reviewer: REVIEWERS[0].id,
      path: 'a.ts',
      chunk: 1,
      chunkLines: 2,
      engine,
      answerWrapperKey: key,
    })
  },
)

test.each([
  {name: 'JSON text', text: JSON.stringify({input: JSON.stringify({findings: [LOW_FINDING]})})},
  {name: 'an object', text: JSON.stringify({input: {findings: [LOW_FINDING]}})},
])('reviewPullRequest posts the findings of a wrapped answer given as $name', async ({text}) => {
  const review = await reviewWithAnswer({engine: 'harness', text, log: vi.fn<LogWideEvent>()})

  expect(review.findings.map(({title, startLine}) => [title, startLine])).toEqual([['Bug', 6]])
})

test.each([
  {name: 'an empty string', text: '{"input": ""}'},
  {name: 'two keys', text: String.raw`{"input": "{\"findings\": []}", "note": "done"}`},
  {name: 'a field of the answer', text: String.raw`{"title": "{\"findings\": []}"}`},
  {name: 'an inner value that is not an answer', text: '{"input": "not json"}'},
  {name: 'a second object in the text', text: String.raw`{"input": "{\"findings\": []}"} {"a": 1}`},
])('reviewPullRequest does not unwrap an answer with $name', async ({text}) => {
  const log = vi.fn<LogWideEvent>()

  const review = await reviewWithAnswer({engine: 'harness', text, log})

  expect(review.failures).toHaveLength(1)
  expect(log.mock.calls.map(([{event}]) => event)).not.toContain('answer unwrapped')
})
