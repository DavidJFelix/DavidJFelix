import {expect, test, vi} from 'vitest'
import {
  type CallerTool,
  type CallerToolsContext,
  type ContextEvent,
  CUT_REPLY_REASON,
  callerToolsPlugin,
  type LiveRequest,
  NO_ANSWER_REASON,
  REVIEW_AGENT_ID,
  type ReviewAgentRequest,
  type SessionHookEvents,
  toLiveRequest,
  toToolSetKey,
} from './caller-tools'

const LIST_DIRECTORY = {
  name: 'list_directory',
  description: 'List a directory.',
  parameters: {type: 'object', properties: {path: {type: 'string'}}},
}

const SESSION = 'ses_live'

const SUBMIT_ANSWER = {
  name: 'submit_answer',
  description: 'Submit the answer.',
  parameters: {type: 'object'},
}

const ANSWER_TOOL = {name: 'submit_answer', note: 'The other tools are off now.'}

const contextEvent = (overrides: Partial<ContextEvent> = {}): ContextEvent => ({
  sessionID: SESSION,
  system: [],
  messages: [{role: 'user'}],
  options: {maxTokens: 256_000},
  tools: Object.fromEntries(
    [LIST_DIRECTORY, SUBMIT_ANSWER].map(({name, description, parameters}) => [
      name,
      {description, input: parameters},
    ]),
  ),
  ...overrides,
})

type HookCallbacks = {
  [Name in keyof SessionHookEvents]: ((event: SessionHookEvents[Name]) => Promise<void> | void)[]
}

const liveRequest = (overrides: Partial<LiveRequest> = {}): LiveRequest => ({
  system: 'You review one pull request.',
  tools: [LIST_DIRECTORY],
  runTool: async () => ({content: 'a.ts\nb.ts'}),
  maxSteps: 3,
  startedAt: Date.now(),
  modelCalls: 0,
  ...overrides,
})

// Runs the plugin setup on a fake OpenCode that has two tools of its own.
async function setUpPlugin(request: LiveRequest, requests = new Map<string, LiveRequest>()) {
  requests.set(SESSION, request)
  const tools = new Map<string, CallerTool | 'built-in'>([
    ['read', 'built-in'],
    ['shell', 'built-in'],
  ])
  const steps = new Map<string, number | undefined>()
  const hooks: HookCallbacks = {context: [], 'http.request': [], 'http.response': []}
  const context: CallerToolsContext = {
    tool: {
      transform: async (edit) =>
        edit({
          list: () => [...tools.keys()].map((id) => ({id})),
          remove: (id) => tools.delete(id),
          add: (tool) => tools.set(tool.name, tool),
        }),
    },
    agent: {
      transform: async (edit) =>
        edit({
          update: (id, update) => {
            const agent: {steps?: number} = {}
            update(agent)
            steps.set(id, agent.steps)
          },
        }),
    },
    session: {
      hook: async (name, callback) => {
        hooks[name].push(callback)
      },
    },
  }
  await callerToolsPlugin({toolSetKey: toToolSetKey(request), requests}).setup(context)
  const callerTool = (name: string) => {
    const tool = tools.get(name)
    if (tool === undefined || tool === 'built-in') {
      throw new Error(`no caller tool ${name}`)
    }
    return tool
  }
  const runHooks = (event: ContextEvent) => {
    for (const hook of hooks.context) {
      void hook(event)
    }
  }
  const sendRequest = async (httpRequest: Request, sessionID = SESSION) => {
    const event = {sessionID, request: httpRequest}
    await hooks['http.request'].reduce(async (earlier, hook) => {
      await earlier
      await hook(event)
    }, Promise.resolve())
    return event.request
  }
  const receiveResponse = (response: Response) => {
    const event = {sessionID: SESSION, response}
    for (const hook of hooks['http.response']) {
      void hook(event)
    }
    return event.response
  }
  return {requests, tools, steps, callerTool, runHooks, sendRequest, receiveResponse}
}

test('the live part of a request leaves out the prompt and the model', () => {
  const live = liveRequest({answerTool: ANSWER_TOOL})

  expect(toLiveRequest({...live, prompt: 'Review a.ts.', model: 'vendor/model'})).toEqual({
    ...live,
    startedAt: expect.any(Number),
  })
})

test('a request without tools needs no callback and no step limit', () => {
  const live = toLiveRequest({prompt: 'Reply with ready.', system: 'Answer.'})

  expect(toToolSetKey(live)).toBe(toToolSetKey())
})

test('a request with tools and no callback is refused', () => {
  expect(() =>
    toLiveRequest({prompt: 'Review a.ts.', system: 'Review.', tools: [LIST_DIRECTORY]}),
  ).toThrow('The request has tools but no runTool, so the harness cannot run a tool call.')
})

test('a session without a live request shares the key of a request without tools', () => {
  expect(toToolSetKey()).toBe(toToolSetKey(liveRequest({tools: [], maxSteps: undefined})))
})

test('requests with the same tools and steps share a key', () => {
  const first = liveRequest({system: 'First.', runTool: async () => ({content: '1'})})
  const second = liveRequest({system: 'Second.', runTool: async () => ({content: '2'})})

  expect(toToolSetKey(first)).toBe(toToolSetKey(second))
})

test.each([
  ['other tools', {tools: [{...LIST_DIRECTORY, name: 'read_file'}]}],
  ['another step limit', {maxSteps: 4}],
])('requests with %s get another key', (_name, overrides) => {
  expect(toToolSetKey(liveRequest(overrides))).not.toBe(toToolSetKey(liveRequest()))
})

test('the model sees only the tools of the caller, as direct tool calls', async () => {
  const {tools, callerTool} = await setUpPlugin(liveRequest())

  expect([...tools.keys()]).toEqual(['list_directory'])
  expect(callerTool('list_directory')).toMatchObject({
    description: LIST_DIRECTORY.description,
    input: LIST_DIRECTORY.parameters,
    options: {codemode: false},
  })
})

test('a tool call runs the callback of its session with the arguments as JSON text', async () => {
  const runTool = vi.fn<NonNullable<ReviewAgentRequest['runTool']>>(async () => ({content: 'a.ts'}))
  const {callerTool, runHooks} = await setUpPlugin(liveRequest({runTool}))
  runHooks(contextEvent())

  const result = await callerTool('list_directory').execute({path: ''}, {sessionID: SESSION})

  expect(result).toEqual({content: 'a.ts'})
  expect(runTool).toHaveBeenCalledWith({name: 'list_directory', arguments: '{"path":""}', step: 1})
})

test('the tool calls of one model call carry its step, and the calls of the next model call carry the next step', async () => {
  const runTool = vi.fn<NonNullable<ReviewAgentRequest['runTool']>>(async () => ({content: 'a.ts'}))
  const {callerTool, runHooks} = await setUpPlugin(liveRequest({runTool}))
  const callTool = (path: string) =>
    callerTool('list_directory').execute({path}, {sessionID: SESSION})

  runHooks(contextEvent())
  await Promise.all([callTool('a'), callTool('b')])
  runHooks(contextEvent())
  await callTool('c')

  expect(runTool.mock.calls.map(([{arguments: args, step}]) => [args, step])).toEqual([
    ['{"path":"a"}', 1],
    ['{"path":"b"}', 1],
    ['{"path":"c"}', 2],
  ])
})

test('a failed callback removes the live request of its session', async () => {
  const failure = new Error('The RPC stub is disconnected.')
  const {callerTool, requests} = await setUpPlugin(
    liveRequest({runTool: async () => Promise.reject(failure)}),
  )

  await expect(callerTool('list_directory').execute({path: ''}, {sessionID: SESSION})).rejects.toBe(
    failure,
  )
  expect(requests.has(SESSION)).toBe(false)
})

test('a tool result can end the turn, and OpenCode gets only its content', async () => {
  const {callerTool, requests} = await setUpPlugin(
    liveRequest({runTool: async () => ({content: 'The answer is in.', endTurn: true})}),
  )

  const result = await callerTool('list_directory').execute({path: ''}, {sessionID: SESSION})

  expect(result).toEqual({content: 'The answer is in.'})
  expect(requests.get(SESSION)?.isTurnEnded).toBe(true)
})

test('a tool result can name the only tool, and the model calls after it get only that tool', async () => {
  const {callerTool, runHooks} = await setUpPlugin(
    liveRequest({runTool: async () => ({content: 'a.ts', onlyTool: 'submit_answer'})}),
  )
  const first = contextEvent()
  const next = contextEvent()

  runHooks(first)
  await callerTool('list_directory').execute({path: ''}, {sessionID: SESSION})
  runHooks(next)

  expect(Object.keys(first.tools)).toEqual(['list_directory', 'submit_answer'])
  expect(Object.keys(next.tools)).toEqual(['submit_answer'])
})

const modelRequest = (body: string) =>
  new Request('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {'content-type': 'application/json', 'content-length': String(body.length)},
    body,
  })

const TOOLS_BODY = {model: 'vendor/model', tools: [{type: 'function'}]}

test('a model call of a session with an only tool must call a tool', async () => {
  const {sendRequest} = await setUpPlugin(liveRequest({onlyTool: 'submit_answer'}))

  const sent = await sendRequest(modelRequest(JSON.stringify(TOOLS_BODY)))

  expect(await sent.json()).toEqual({...TOOLS_BODY, tool_choice: 'required'})
  expect(sent.headers.get('content-length')).toBeNull()
  expect(sent.headers.get('content-type')).toBe('application/json')
})

test.each([
  ['the tool choice of OpenCode', JSON.stringify({...TOOLS_BODY, tool_choice: 'none'})],
  ['no tools', JSON.stringify({model: 'vendor/model'})],
  ['an empty tool list', JSON.stringify({model: 'vendor/model', tools: []})],
  ['a body that is not JSON', 'not json'],
])('a model call with %s keeps its request', async (_name, body) => {
  const {sendRequest} = await setUpPlugin(liveRequest({onlyTool: 'submit_answer'}))
  const request = modelRequest(body)

  expect(await sendRequest(request)).toBe(request)
})

test('a model call of a session without an only tool keeps its request', async () => {
  const {sendRequest} = await setUpPlugin(liveRequest())
  const request = modelRequest(JSON.stringify(TOOLS_BODY))

  expect(await sendRequest(request)).toBe(request)
})

const ANSWER_SHAPE = {
  type: 'object',
  properties: {findings: {type: 'array', items: {type: 'object'}}},
  required: ['findings'],
}

const SHAPED_ANSWER = {...SUBMIT_ANSWER, modelParameters: ANSWER_SHAPE}

const toolOf = (name: string, parameters: object) => ({
  type: 'function',
  function: {name, description: `The ${name} tool.`, parameters},
})

const BODY_WITH_TWO_TOOLS = {
  model: 'vendor/model',
  tools: [
    toolOf('list_directory', LIST_DIRECTORY.parameters),
    toolOf('submit_answer', SUBMIT_ANSWER.parameters),
  ],
}

test('the model sees the model parameters of a tool, and OpenCode keeps its parameters', async () => {
  const {sendRequest, callerTool} = await setUpPlugin(
    liveRequest({tools: [LIST_DIRECTORY, SHAPED_ANSWER]}),
  )

  const sent = await sendRequest(modelRequest(JSON.stringify(BODY_WITH_TWO_TOOLS)))

  expect(await sent.json()).toEqual({
    ...BODY_WITH_TWO_TOOLS,
    tools: [
      toolOf('list_directory', LIST_DIRECTORY.parameters),
      toolOf('submit_answer', ANSWER_SHAPE),
    ],
  })
  expect(sent.headers.get('content-length')).toBeNull()
  expect(callerTool('submit_answer').input).toEqual(SUBMIT_ANSWER.parameters)
})

test('the model parameters stay in a model call that must call a tool', async () => {
  const {sendRequest} = await setUpPlugin(
    liveRequest({tools: [SHAPED_ANSWER], onlyTool: 'submit_answer'}),
  )

  const sent = await sendRequest(
    modelRequest(JSON.stringify({...BODY_WITH_TWO_TOOLS, tools: [toolOf('submit_answer', {})]})),
  )

  expect(await sent.json()).toEqual({
    ...BODY_WITH_TWO_TOOLS,
    tools: [toolOf('submit_answer', ANSWER_SHAPE)],
    tool_choice: 'required',
  })
})

test('a tool that is not a function tool keeps its place in the model call', async () => {
  const {sendRequest} = await setUpPlugin(liveRequest({tools: [SHAPED_ANSWER]}))
  const tools = ['web_search', {type: 'web_search'}, toolOf('submit_answer', {})]

  const sent = await sendRequest(modelRequest(JSON.stringify({model: 'vendor/model', tools})))

  expect(await sent.json()).toEqual({
    model: 'vendor/model',
    tools: ['web_search', {type: 'web_search'}, toolOf('submit_answer', ANSWER_SHAPE)],
  })
})

test.each([
  ['no tools', JSON.stringify({model: 'vendor/model'})],
  ['a body that is not JSON', 'not json'],
])(
  'a model call with %s keeps its request when a tool has model parameters',
  async (_name, body) => {
    const {sendRequest} = await setUpPlugin(liveRequest({tools: [SHAPED_ANSWER]}))
    const request = modelRequest(body)

    expect(await sendRequest(request)).toBe(request)
  },
)

test('the end of a turn does not bring back a request that a failed tool call removed', async () => {
  const requests = new Map<string, LiveRequest>()
  const {callerTool} = await setUpPlugin(
    liveRequest({
      runTool: async () => {
        requests.delete(SESSION)
        return {content: 'The answer is in.', endTurn: true}
      },
    }),
    requests,
  )

  await callerTool('list_directory').execute({path: ''}, {sessionID: SESSION})

  expect(requests.has(SESSION)).toBe(false)
})

test('a tool call of a session without a live request fails', async () => {
  const {callerTool} = await setUpPlugin(liveRequest())

  await expect(
    callerTool('list_directory').execute({path: ''}, {sessionID: 'ses_gone'}),
  ).rejects.toThrow('The caller of session ses_gone is gone.')
})

test('the system prompt of the caller replaces the whole system prompt', async () => {
  const {runHooks} = await setUpPlugin(liveRequest())
  const event = contextEvent({
    system: [
      {type: 'text', text: 'You are an AI agent running in OpenCode.'},
      {type: 'text', text: '<env>Working directory: /bundle</env>'},
    ],
  })

  runHooks(event)

  expect(event.system).toEqual([{type: 'text', text: 'You review one pull request.'}])
})

test('a session without a live request stops before the model call', async () => {
  const {runHooks} = await setUpPlugin(liveRequest())

  expect(() => runHooks(contextEvent({sessionID: 'ses_gone'}))).toThrow(
    'The caller of session ses_gone is gone.',
  )
})

test('a request whose turn ended stops before the next model call', async () => {
  const {runHooks} = await setUpPlugin(liveRequest({isTurnEnded: true}))

  expect(() => runHooks(contextEvent())).toThrow(`The caller ended the turn of session ${SESSION}.`)
})

test('each model call gets the caps of the tool loop', async () => {
  const {runHooks} = await setUpPlugin(liveRequest())
  const event = contextEvent()

  runHooks(event)

  expect(event.options).toEqual({
    maxTokens: 32_000,
    reasoning: {effort: 'medium'},
    temperature: 1,
    topP: 0.95,
  })
})

const CUT_REPLY = [{role: 'user'}, {role: 'assistant'}, {role: 'user'}]

const CUT_ANSWER_CALL = [
  {role: 'user'},
  {role: 'assistant'},
  {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        name: 'submit_answer',
        result: {
          type: 'error',
          value: {
            error: {
              type: 'tool.input-incomplete',
              message:
                'The tool call was not executed because the output token limit (stop reason: length) was reached before you could complete the arguments.',
            },
            content: [],
          },
        },
      },
    ],
  },
]

const NOTE_MESSAGE = {role: 'user', content: [{type: 'text', text: ANSWER_TOOL.note}]}

test('a reply that the length limit cut ends a request without an answer tool before OpenCode asks the model to go on', async () => {
  const {runHooks, requests} = await setUpPlugin(liveRequest())

  expect(() => runHooks(contextEvent({messages: CUT_REPLY}))).toThrow(CUT_REPLY_REASON)
  expect(requests.get(SESSION)).toMatchObject({endedByCut: true, modelCalls: 0})
})

test.each([
  ['a cut reply', CUT_REPLY, [...CUT_REPLY.slice(0, -1), NOTE_MESSAGE]],
  ['a cut answer call', CUT_ANSWER_CALL, [...CUT_ANSWER_CALL, NOTE_MESSAGE]],
])(
  'after %s, the next model call is the answer call: no reasoning, only the answer tool, and the note',
  async (_name, messages, sent) => {
    const {runHooks, requests} = await setUpPlugin(liveRequest({answerTool: ANSWER_TOOL}))
    const event = contextEvent({messages})

    runHooks(event)

    expect(event.options).toMatchObject({maxTokens: 32_000, reasoning: {effort: 'none'}})
    expect(Object.keys(event.tools)).toEqual(['submit_answer'])
    expect(event.messages).toEqual(sent)
    expect(requests.get(SESSION)).toMatchObject({
      modelCalls: 1,
      answerCallWithoutReasoning: true,
      onlyTool: 'submit_answer',
    })
  },
)

test('the answer call must call a tool', async () => {
  const {runHooks, sendRequest} = await setUpPlugin(liveRequest({answerTool: ANSWER_TOOL}))
  runHooks(contextEvent({messages: CUT_REPLY}))

  const sent = await sendRequest(modelRequest(JSON.stringify(TOOLS_BODY)))

  expect(await sent.json()).toMatchObject({tool_choice: 'required'})
})

test('a cut of the answer call ends the request', async () => {
  const {runHooks, requests} = await setUpPlugin(
    liveRequest({answerTool: ANSWER_TOOL, answerCallWithoutReasoning: true}),
  )

  expect(() =>
    runHooks(
      contextEvent({messages: [...CUT_ANSWER_CALL, NOTE_MESSAGE, ...CUT_ANSWER_CALL.slice(1)]}),
    ),
  ).toThrow(CUT_REPLY_REASON)
  expect(requests.get(SESSION)?.endedByCut).toBe(true)
})

test('a model call after an answer call that did not end the turn ends the request', async () => {
  const {runHooks, requests} = await setUpPlugin(
    liveRequest({answerTool: ANSWER_TOOL, answerCallWithoutReasoning: true}),
  )
  const messages = [...CUT_REPLY.slice(0, -1), NOTE_MESSAGE, {role: 'assistant'}, {role: 'tool'}]

  expect(() => runHooks(contextEvent({messages}))).toThrow(NO_ANSWER_REASON)
  expect(requests.get(SESSION)?.endedByCut).toBeUndefined()
})

test('a request with an answer tool and no cut reply gets an ordinary model call', async () => {
  const {runHooks, requests} = await setUpPlugin(liveRequest({answerTool: ANSWER_TOOL}))
  const event = contextEvent({messages: [{role: 'user'}, {role: 'assistant'}, {role: 'tool'}]})

  runHooks(event)

  expect(event.options).toMatchObject({reasoning: {effort: 'medium'}})
  expect(Object.keys(event.tools)).toEqual(['list_directory', 'submit_answer'])
  expect(requests.get(SESSION)?.answerCallWithoutReasoning).toBeUndefined()
})

test('the step limit of the request goes to the review agent', async () => {
  const {steps} = await setUpPlugin(liveRequest({maxSteps: 5}))

  expect(Object.fromEntries(steps)).toEqual({[REVIEW_AGENT_ID]: 5})
})

test('a request without a step limit keeps the agent as it is', async () => {
  const {steps} = await setUpPlugin(liveRequest({maxSteps: undefined}))

  expect(steps.size).toBe(0)
})

const OPEN_STREAM = 'data: {"choices":[{"index":0,"delta":{"reasoning":"Let me check"}}]}\n\n'

// The provider sends one event and keeps the stream open.
const openStreamResponse = () =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(OPEN_STREAM))
      },
    }),
  )

const LATE = {answerTool: ANSWER_TOOL, answerDeadlineMs: 1_000, startedAt: Date.now() - 2_000}

test('at the answer deadline the forced call is cut, and the answer call follows with the flags on its tool calls', async () => {
  const runTool = vi.fn<NonNullable<ReviewAgentRequest['runTool']>>(async () => ({
    content: 'The answer is in.',
  }))
  const {runHooks, receiveResponse, requests, callerTool} = await setUpPlugin(
    liveRequest({
      answerTool: ANSWER_TOOL,
      answerDeadlineMs: 50,
      onlyTool: 'submit_answer',
      runTool,
      tools: [LIST_DIRECTORY, SUBMIT_ANSWER],
    }),
  )
  runHooks(contextEvent())

  const text = await receiveResponse(openStreamResponse()).text()
  const event = contextEvent({messages: CUT_REPLY})
  runHooks(event)
  await callerTool('submit_answer').execute({findings: []}, {sessionID: SESSION})

  expect(text).toContain('"finish_reason":"length"')
  expect(event.options).toMatchObject({reasoning: {effort: 'none'}})
  expect(Object.keys(event.tools)).toEqual(['submit_answer'])
  expect(requests.get(SESSION)).toMatchObject({
    modelCalls: 2,
    deadlineCut: true,
    answerCallWithoutReasoning: true,
  })
  expect(runTool).toHaveBeenCalledWith({
    name: 'submit_answer',
    arguments: '{"findings":[]}',
    step: 2,
    answerCallWithoutReasoning: true,
    deadlineCut: true,
  })
})

test('a model call that starts after the answer deadline is the answer call', async () => {
  const {runHooks, requests} = await setUpPlugin(liveRequest(LATE))
  const messages = [{role: 'user'}, {role: 'assistant'}, {role: 'tool'}]
  const event = contextEvent({messages})

  runHooks(event)

  expect(event.options).toMatchObject({reasoning: {effort: 'none'}})
  expect(Object.keys(event.tools)).toEqual(['submit_answer'])
  expect(event.messages).toEqual([...messages, NOTE_MESSAGE])
  expect(requests.get(SESSION)).toMatchObject({answerCallWithoutReasoning: true})
  expect(requests.get(SESSION)?.deadlineCut).toBeUndefined()
})

test('a model call before the answer deadline is an ordinary model call', async () => {
  const {runHooks, requests} = await setUpPlugin(liveRequest({...LATE, startedAt: Date.now()}))
  const event = contextEvent()

  runHooks(event)

  expect(event.options).toMatchObject({reasoning: {effort: 'medium'}})
  expect(requests.get(SESSION)?.answerCallWithoutReasoning).toBeUndefined()
})

test('a model call of a request without an answer tool has no deadline and no watch', async () => {
  const {runHooks, receiveResponse, requests} = await setUpPlugin(
    liveRequest({...LATE, answerTool: undefined}),
  )
  const event = contextEvent()
  const response = openStreamResponse()

  runHooks(event)

  expect(event.options).toMatchObject({reasoning: {effort: 'medium'}})
  expect(requests.get(SESSION)?.answerCallWithoutReasoning).toBeUndefined()
  expect(receiveResponse(response)).toBe(response)
})

// The deadline of `LATE` has passed, so a deadline would cut the stream at once.
async function readAfterDeadline(request: LiveRequest) {
  const {receiveResponse, requests} = await setUpPlugin(request)
  const reader = receiveResponse(openStreamResponse()).body?.getReader()
  const first = await reader?.read()
  await new Promise((resolve) => setTimeout(resolve, 20))
  const deadlineCut = requests.get(SESSION)?.deadlineCut
  await reader?.cancel()
  return {text: new TextDecoder().decode(first?.value), deadlineCut}
}

test.each([
  ['a model call of a request without an answer deadline', {answerDeadlineMs: undefined}],
  ['the answer call', {answerCallWithoutReasoning: true as const}],
])('%s is not cut', async (_name, fields) => {
  const {text, deadlineCut} = await readAfterDeadline(liveRequest({...LATE, ...fields}))

  expect(text).toBe(OPEN_STREAM)
  expect(deadlineCut).toBeUndefined()
})

const EMPTY_STOP = `${OPEN_STREAM}data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n`

test('an empty stop is a cut reply, and the answer call follows with the flag on its tool calls', async () => {
  const runTool = vi.fn<NonNullable<ReviewAgentRequest['runTool']>>(async () => ({
    content: 'The answer is in.',
  }))
  const {runHooks, receiveResponse, requests, callerTool} = await setUpPlugin(
    liveRequest({answerTool: ANSWER_TOOL, runTool, tools: [LIST_DIRECTORY, SUBMIT_ANSWER]}),
  )
  runHooks(contextEvent())

  const text = await receiveResponse(new Response(EMPTY_STOP)).text()
  const event = contextEvent({messages: CUT_REPLY})
  runHooks(event)
  await callerTool('submit_answer').execute({findings: []}, {sessionID: SESSION})

  expect(text).toContain('"finish_reason":"length"')
  expect(Object.keys(event.tools)).toEqual(['submit_answer'])
  expect(requests.get(SESSION)).toMatchObject({
    emptyStopCut: true,
    answerCallWithoutReasoning: true,
  })
  expect(runTool).toHaveBeenCalledWith({
    name: 'submit_answer',
    arguments: '{"findings":[]}',
    step: 2,
    answerCallWithoutReasoning: true,
    emptyStopCut: true,
  })
})

test('an empty stop of the answer call stays as it is and marks the request', async () => {
  const {receiveResponse, requests} = await setUpPlugin(
    liveRequest({answerTool: ANSWER_TOOL, answerCallWithoutReasoning: true}),
  )

  const text = await receiveResponse(new Response(EMPTY_STOP)).text()

  expect(text).toBe(EMPTY_STOP)
  expect(requests.get(SESSION)).toMatchObject({answerCallEmptyStop: true})
  expect(requests.get(SESSION)?.emptyStopCut).toBeUndefined()
})

test('an empty stop after the caller is gone marks nothing', async () => {
  const requests = new Map<string, LiveRequest>()
  const {receiveResponse} = await setUpPlugin(liveRequest({answerTool: ANSWER_TOOL}), requests)
  const response = receiveResponse(new Response(EMPTY_STOP))
  requests.delete(SESSION)

  await response.text()

  expect(requests.has(SESSION)).toBe(false)
})
