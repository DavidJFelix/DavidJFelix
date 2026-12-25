/// <reference types="bun" />
// Pre-merge smoke gate: boots the Worker build of `vite build --mode smoke` in
// workerd (`vite preview`) and sends requests through the ReviewAgent Durable
// Object. OpenCode starts in the object, calls the model, and returns the
// answers with their usage. A local server answers in place of OpenRouter, so
// the test needs no secret and no network.
//
// 1. `/smoke` sends a request without tools. The model must get no tools and
//    the system prompt of the request.
// 2. `/smoke/cut` sends a request whose reply the model server cuts, as at the
//    output token cap. The request must end after that one model call, with a
//    reason that gives the output tokens of the cut.
// 3. `/smoke/models` sends a request with a model of the model list of
//    OpenCode, and one with a model that is not in the list. The first must
//    reach the model server with its model. The second must end without a
//    model call, and its reason must name the model.
// 4. `/smoke/tools` sends four requests at the same time, each with one tool.
//    The model must get only the tool and the system prompt of its request.
//    The tool result must be in the next model call. The request whose
//    callback fails must end without another model call. The request whose
//    tool result ends the turn must also end without another model call, and
//    its answer must be `done` with the reason "ended by the caller".
// 5. `/smoke/only-tool` sends a request whose tool result names submit_answer
//    as the only tool. The next model call must have only that tool and the
//    tool choice `required`, and the turn must end at the submit_answer call.
// 6. `/smoke/answer-call` sends three requests with an answer tool. The model
//    server cuts the first reply of the first, the first submit_answer call of
//    the second, and every reply of the third. The next model call of each must
//    be the one answer call. It must have no reasoning, only submit_answer, the
//    tool choice `required`, and the note as its last message. The first two must end at
//    the submit_answer call. The third must end after the cut of its answer
//    call, with a reason that names the answer call.
// 7. `/smoke/deadline` sends three requests with an answer deadline. The
//    model server keeps open the stream of the forced call of the first and the
//    stream of the first model call of the second, in the middle of a tool call.
//    The tool callback of the third answers after the deadline. At the deadline
//    the harness must end each open stream as a cut reply and close the
//    provider stream. The next model call of each must be the answer call, and
//    each must end at its submit_answer call soon after the deadline.
// 8. `/smoke/empty-stop` sends three requests with an answer tool. The model
//    server ends the first reply of the first with reasoning only and finish
//    reason `stop`, and every reply of the third. It answers the second with
//    text. The next model call of the first and the third must be the one
//    answer call. The first must end at its submit_answer call. The third must
//    end with a reason that names finish reason `stop`. The second must end
//    with the text after one model call.
// 9. `/smoke/steps` sends a request whose model makes two tool calls in its
//    first model call and one in its second. The callback must get step 1
//    with the first two calls and step 2 with the third.
// 10. `/smoke/model-parameters` sends a request whose submit_answer tool has
//    model parameters that the arguments of the model do not match. The model
//    must get the model parameters, and the callback must get the call.
// 11. `/smoke/concurrent` sends many requests with the three read tools at the
//    same time. Each must answer, each callback must get only the tool call of
//    its request, and the first model calls of all requests must be open on
//    the model server at the same time.
// 12. `/smoke/storage` reads the database of the object after the first request
//    and after all requests. OpenCode must have the same number of rows, so no
//    request leaves its prompt, tool results or answer behind.
// 13. Each model call of all requests must have the caps of a model call of the
//    tool loop in revision.city. An answer call has them without reasoning.
//
// The model server sends each reply in small pieces, so each request with an
// answer tool also proves that the harness passes on events that the network
// splits.
//
// The Worker serves these paths only when SMOKE_TEST is `true`, which only this
// script sets.
//
// Before the Worker starts, the script reads the build. Cloudflare counts the
// compile of the main module and of its static imports in the Worker start,
// which it limits to 1 second. OpenCode must stay out of them.

import {existsSync, readFileSync, statSync} from 'node:fs'
import {dirname, resolve} from 'node:path'

const PORT = Number(process.env.SMOKE_PORT ?? 4391)
const MODEL_PORT = Number(process.env.SMOKE_MODEL_PORT ?? 4392)
const BASE_URL = `http://127.0.0.1:${PORT}`
const READY_TIMEOUT_MS = 60_000
const ANSWER = 'ready'
// Each model call waits this long, so that the requests of `/smoke/concurrent`
// overlap.
const MODEL_DELAY_MS = 1_000
const USAGE = {prompt_tokens: 1200, completion_tokens: 8, total_tokens: 1208, cost: 0.0001}
// The model server cuts the reply to a request whose system prompt has this.
const CUT_MARK = 'The cap cuts your reply.'
// The model server cuts each reply with reasoning to a request whose system
// prompt has this.
const CUT_FIRST_MARK = 'The cap cuts your first reply.'
// The model server cuts a submit_answer call with reasoning for a request whose
// system prompt has this.
const CUT_CALL_MARK = 'The cap cuts your first tool call.'
// The model server makes two tool calls at once for a request whose system
// prompt has this.
const STEPS_MARK = 'Call two tools at once.'
// The model server keeps the stream of the forced call open for a request
// whose system prompt has this.
const HOLD_FORCED_MARK = 'Your forced call does not end.'
// The model server keeps the stream of the first model call open in the middle
// of a read_file call for a request whose system prompt has this.
const HOLD_CALL_MARK = 'Your first tool call does not end.'
// The model server ends the first reply with reasoning only and finish reason
// `stop` for a request whose system prompt has this.
const EMPTY_FIRST_MARK = 'Your first reply is empty.'
// The model server ends each reply in this way for a request whose system
// prompt has this.
const EMPTY_MARK = 'Your replies are empty.'
// The model server answers with text for a request whose system prompt has
// this.
const TEXT_MARK = 'Your reply is text.'
// The longest time from the deadline to the answer: the answer call waits
// `MODEL_DELAY_MS`.
const MAX_ANSWER_AFTER_DEADLINE_MS = 3_000
const CAPS = {
  max_completion_tokens: 32_000,
  reasoning: {effort: 'medium'},
  temperature: 1,
  top_p: 0.95,
}
const ANSWER_CALL_CAPS = {...CAPS, reasoning: {effort: 'none'}}
// One for each request of `/smoke/answer-call` and `/smoke/deadline`, and two
// of `/smoke/empty-stop`.
const ANSWER_CALL_COUNT = 8

const BUILD_CONFIG = '.cloudflare/output/v1/config.json'
const MAIN_MODULE = '.cloudflare/output/v1/workers/default/bundle/index.js'
// The startup modules are about 210 KB, the whole Worker about 16 MB.
const MAX_STARTUP_BYTES = 1024 * 1024
const STATIC_IMPORT =
  /(?:^|[;}\n])\s*(?:import|export)\s*(?:[\w$*{}\s,]+from\s*)?["'](\.[^"']+)["']/g

function startupModules(file: string, seen = new Set<string>()): Set<string> {
  if (!seen.has(file) && existsSync(file)) {
    seen.add(file)
    for (const [, path] of readFileSync(file, 'utf8').matchAll(STATIC_IMPORT)) {
      startupModules(resolve(dirname(file), path), seen)
    }
  }
  return seen
}

function checkBuild(): string | null {
  if (!existsSync(BUILD_CONFIG)) {
    return 'the build is missing -- run `bun run smoke`, which builds it'
  }
  const config: unknown = JSON.parse(readFileSync(BUILD_CONFIG, 'utf8'))
  const mode =
    isRecord(config) && isRecord(config.buildContext) ? config.buildContext.mode : undefined
  if (mode !== 'smoke') {
    return `the build has the mode ${String(mode)}, not smoke -- run \`bun run smoke\`, which builds it`
  }
  const modules = startupModules(MAIN_MODULE)
  const bytes = [...modules].reduce((sum, file) => sum + statSync(file).size, 0)
  return bytes > MAX_STARTUP_BYTES
    ? `the main module and its static imports are ${bytes} bytes, more than ${MAX_STARTUP_BYTES}: is OpenCode imported statically?`
    : null
}

interface ModelCall {
  model: string
  system: string
  tools: string[]
  toolParameters: Record<string, unknown>
  earlierReplies: number
  toolChoice: unknown
  last?: Record<string, unknown>
  caps: Record<string, unknown>
}

const modelCalls: ModelCall[] = []
// The system prompts of the requests whose open stream the harness closed.
const closedStreams = new Set<string>()
let openModelCalls = 0
let mostOpenModelCalls = 0

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : []

// The fields of an OpenRouter chat request that the checks read.
function toModelCall(body: unknown): ModelCall {
  const request = isRecord(body) ? body : {}
  const messages = records(request.messages)
  return {
    model: String(request.model),
    system: messages
      .filter(({role}) => role === 'system')
      .map(({content}) => String(content))
      .join('\n'),
    tools: records(request.tools).map((tool) =>
      isRecord(tool.function) ? String(tool.function.name) : '',
    ),
    toolParameters: Object.fromEntries(
      records(request.tools)
        .map((tool) => tool.function)
        .filter(isRecord)
        .map(({name, parameters}) => [String(name), parameters]),
    ),
    earlierReplies: messages.filter(({role}) => role === 'assistant').length,
    toolChoice: request.tool_choice,
    last: messages.at(-1),
    caps: Object.fromEntries(Object.keys(CAPS).map((key) => [key, request[key]])),
  }
}

// The tool call carries the system prompt, so each callback can show that it
// got only the tool call of its own request.
const toolArguments = (system: string) => JSON.stringify({path: system})

const toolCalls = (system: string, names: readonly (string | undefined)[]) => ({
  role: 'assistant',
  content: null,
  tool_calls: names.map((name, index) => ({
    index,
    id: `call_smoke_${index}`,
    type: 'function',
    function: {name, arguments: toolArguments(system)},
  })),
})

const sameJson = (actual: unknown, expected: unknown) =>
  JSON.stringify(actual) === JSON.stringify(expected)

const isAnswerCall = ({caps}: ModelCall) => sameJson(caps, ANSWER_CALL_CAPS)

const cutsReply = (call: ModelCall) =>
  call.system.includes(CUT_MARK) || (call.system.includes(CUT_FIRST_MARK) && !isAnswerCall(call))

const cutsToolCall = (call: ModelCall) => call.system.includes(CUT_CALL_MARK) && !isAnswerCall(call)

const repliesEmpty = (call: ModelCall) =>
  call.system.includes(EMPTY_MARK) ||
  (call.system.includes(EMPTY_FIRST_MARK) && !isAnswerCall(call))

// The model calls the first tool once, then answers with the tool result. A
// request without tools gets the answer `ready`. A model call that must call a
// tool calls the first tool.
function reply(call: ModelCall): object {
  const {system, tools, earlierReplies, toolChoice, last} = call
  // OpenRouter sends an empty `content` with the reasoning.
  if (repliesEmpty(call)) {
    return {role: 'assistant', content: '', reasoning: 'Let me check the file once'}
  }
  if (system.includes(TEXT_MARK)) {
    return {role: 'assistant', content: ANSWER}
  }
  if (toolChoice === 'required') {
    return toolCalls(system, [tools[0]])
  }
  if (cutsToolCall(call)) {
    return toolCalls(system, ['submit_answer'])
  }
  if (cutsReply(call)) {
    return {role: 'assistant', content: ANSWER}
  }
  if (system.includes(STEPS_MARK) && earlierReplies < 2) {
    return toolCalls(system, earlierReplies === 0 ? tools.slice(0, 2) : tools.slice(2, 3))
  }
  if (last?.role === 'user' && tools.length > 0) {
    return toolCalls(system, [tools[0]])
  }
  return {
    role: 'assistant',
    content: last?.role === 'tool' ? `done: ${String(last.content)}` : ANSWER,
  }
}

function finishReason(call: ModelCall, delta: object): string {
  if (cutsReply(call) || cutsToolCall(call)) {
    return 'length'
  }
  return 'tool_calls' in delta ? 'tool_calls' : 'stop'
}

const chunkOf = (call: ModelCall, fields: object) =>
  `data: ${JSON.stringify({id: 'smoke', object: 'chat.completion.chunk', created: 0, model: call.model, ...fields})}\n\n`

const holdsStream = (call: ModelCall) =>
  !isAnswerCall(call) &&
  ((call.system.includes(HOLD_FORCED_MARK) && call.toolChoice === 'required') ||
    (call.system.includes(HOLD_CALL_MARK) && call.earlierReplies === 0))

// The stream sends a part of the reply and does not end.
function holdStream(call: ModelCall, signal: AbortSignal): Response {
  const delta = call.system.includes(HOLD_CALL_MARK)
    ? {
        tool_calls: [
          {
            index: 0,
            id: 'call_smoke_held',
            type: 'function',
            function: {name: 'read_file', arguments: '{"pa'},
          },
        ],
      }
    : {reasoning: 'Let me check the file once more.'}
  const close = () => {
    closedStreams.add(call.system)
  }
  signal.addEventListener('abort', close, {once: true})
  const first = chunkOf(call, {choices: [{index: 0, delta, finish_reason: null}]})
  return new Response(
    new ReadableStream({
      start: (controller) => {
        controller.enqueue(new TextEncoder().encode(first))
      },
      cancel: close,
    }),
    {headers: {'content-type': 'text/event-stream'}},
  )
}

// The network can end a chunk in the middle of an event, so each stream from
// `streamAnswer` comes in small pieces.
const PIECE_LENGTH = 16
const PIECE_DELAY_MS = 2

// One streamed chat completion in the format of OpenRouter: the message, the
// finish reason, and then the usage.
function streamAnswer(call: ModelCall): Response {
  const delta = reply(call)
  const chunk = (fields: object) => chunkOf(call, fields)
  const text = [
    chunk({choices: [{index: 0, delta, finish_reason: null}]}),
    chunk({choices: [{index: 0, delta: {}, finish_reason: finishReason(call, delta)}]}),
    chunk({choices: [], usage: USAGE}),
    'data: [DONE]\n\n',
  ].join('')
  const encoder = new TextEncoder()
  let sent = 0
  return new Response(
    new ReadableStream({
      async pull(controller) {
        if (sent >= text.length) {
          controller.close()
          return
        }
        await Bun.sleep(PIECE_DELAY_MS)
        controller.enqueue(encoder.encode(text.slice(sent, sent + PIECE_LENGTH)))
        sent += PIECE_LENGTH
      },
    }),
    {headers: {'content-type': 'text/event-stream'}},
  )
}

const buildProblem = checkBuild()
if (buildProblem !== null) {
  console.error(`::error::smoke test failed — ${buildProblem}`)
  process.exit(1)
}

const modelServer = Bun.serve({
  port: MODEL_PORT,
  hostname: '127.0.0.1',
  async fetch(request) {
    if (!new URL(request.url).pathname.endsWith('/chat/completions')) {
      return new Response('Not found', {status: 404})
    }
    const call = toModelCall(await request.json())
    modelCalls.push(call)
    openModelCalls += 1
    mostOpenModelCalls = Math.max(mostOpenModelCalls, openModelCalls)
    await Bun.sleep(MODEL_DELAY_MS)
    openModelCalls -= 1
    return holdsStream(call) ? holdStream(call, request.signal) : streamAnswer(call)
  },
})

// The script starts the vite binary itself, not through `bun run`. A kill of
// the `bun run` wrapper does not stop the server, which then keeps the port.
// The smoke mode declares the three values as secrets, and a declared secret
// gets its local value from the process environment. vite.config.ts keeps the
// Durable Object storage in memory, so each run starts with an empty database.
const worker = Bun.spawn(
  [
    'node_modules/.bin/vite',
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    String(PORT),
    '--strictPort',
  ],
  {
    env: {
      ...process.env,
      CI: 'true',
      SMOKE_TEST: 'true',
      OPENROUTER_API_KEY: 'smoke',
      OPENROUTER_BASE_URL: `http://127.0.0.1:${MODEL_PORT}/api/v1`,
    },
    stdout: 'ignore',
    stderr: 'ignore',
  },
)

// Any HTTP answer means that the Worker runs. `/` answers 404.
async function waitForReady(deadline = Date.now() + READY_TIMEOUT_MS): Promise<boolean> {
  try {
    await fetch(BASE_URL, {signal: AbortSignal.timeout(2_000)})
    return true
  } catch {
    if (Date.now() >= deadline) {
      return false
    }
  }
  await Bun.sleep(500)
  return waitForReady(deadline)
}

async function get(path: string): Promise<unknown> {
  const response = await fetch(new URL(path, BASE_URL), {signal: AbortSignal.timeout(60_000)})
  if (!response.ok) {
    throw new Error(`${path} -> HTTP ${response.status}`)
  }
  return response.json()
}

// OpenCode sends the tools in the order of their names.
const sameTools = (actual: readonly string[], expected: readonly string[]) =>
  sameJson(actual, expected.toSorted())

// OpenRouter takes the content of a message as text or as text parts.
const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : records(content)
        .map(({text}) => String(text))
        .join('')

const answerOf = (result: Record<string, unknown>) => (isRecord(result.answer) ? result.answer : {})

const callsWithSystem = (system: unknown) => modelCalls.filter((call) => call.system === system)

// A request without tools that the model answered once, with its model.
function checkAnswered(path: string, result: Record<string, unknown>): string | null {
  const answer = answerOf(result)
  if (answer.status !== 'done' || answer.text !== ANSWER) {
    return `${path} -> the harness did not answer: ${JSON.stringify(result)}`
  }
  if (answer.costUsd !== USAGE.cost || answer.outputTokens !== USAGE.completion_tokens) {
    return `${path} -> the answer has the wrong usage: ${JSON.stringify(answer)}`
  }
  const calls = callsWithSystem(result.system)
  const [call, ...others] = calls
  if (call === undefined || others.length > 0 || call.model !== answer.model) {
    return `${path} -> expected one call to ${String(answer.model)}, got ${JSON.stringify(calls)}`
  }
  return call.tools.length === 0 ? null : `${path} -> the model got tools: ${JSON.stringify(call)}`
}

async function checkPrompt(): Promise<string | null> {
  const result = await get('/smoke')
  const problem = checkAnswered('/smoke', isRecord(result) ? result : {})
  // A second model call means that OpenCode used a model that the test did not ask for.
  if (problem === null && modelCalls.length > 1) {
    return `/smoke -> expected one model call, got ${JSON.stringify(modelCalls)}`
  }
  return problem
}

const CUT_TOKENS = `after ${USAGE.completion_tokens} output tokens`

// The answer keeps the usage of the cut reply.
async function checkCut(): Promise<string | null> {
  const result = await get('/smoke/cut')
  const {system, answer} = isRecord(result) ? result : {}
  const calls = callsWithSystem(system)
  const ended =
    isRecord(answer) &&
    answer.status === 'unanswered' &&
    String(answer.reason).includes(`the model reply ${CUT_TOKENS}`) &&
    answer.outputTokens === USAGE.completion_tokens &&
    answer.answerCallWithoutReasoning === false
  return ended && calls.length === 1
    ? null
    : `/smoke/cut -> a cut reply did not end the request: ${JSON.stringify({result, calls})}`
}

// The cut tool call never reaches the callback.
function checkAnswerCallCase(result: Record<string, unknown>): string | null {
  const {system, note, calls} = result
  const answer = answerOf(result)
  const [first, second, ...others] = callsWithSystem(system)
  const followsCut =
    first !== undefined &&
    sameJson(first.caps, CAPS) &&
    second !== undefined &&
    isAnswerCall(second) &&
    sameTools(second.tools, ['submit_answer']) &&
    second.toolChoice === 'required' &&
    second.last?.role === 'user' &&
    textOf(second.last.content) === note
  if (!followsCut || others.length > 0) {
    return `${String(system)} The model call after the cut was not the one answer call: ${JSON.stringify({first, second, others})}`
  }
  const isCutAgain = String(system).includes(CUT_MARK)
  const ended = isCutAgain
    ? answer.status === 'unanswered' &&
      String(answer.reason).includes(`the answer call without reasoning ${CUT_TOKENS}`) &&
      records(calls).length === 0
    : answer.status === 'done' &&
      answer.reason === 'ended by the caller' &&
      sameJson(
        records(calls).map(({name, step}) => `${String(step)} ${String(name)}`),
        ['2 submit_answer'],
      )
  return ended && answer.answerCallWithoutReasoning === true
    ? null
    : `${String(system)} The answer call did not end the request: ${JSON.stringify(result)}`
}

async function checkAnswerCall(): Promise<string | null> {
  const results = records(await get('/smoke/answer-call'))
  const problems = results.map(checkAnswerCallCase).filter((problem) => problem !== null)
  if (results.length === 0) {
    problems.push('no request ran')
  }
  return problems.length === 0 ? null : `/smoke/answer-call -> ${problems.join('; ')}`
}

const stepsOf = (calls: unknown) =>
  records(calls).map(({name, step, answerCallWithoutReasoning, deadlineCut, emptyStopCut}) =>
    [
      step,
      name,
      answerCallWithoutReasoning === true && 'answer call',
      deadlineCut === true && 'cut',
      emptyStopCut === true && 'empty stop',
    ]
      .filter(Boolean)
      .join(' '),
  )

// The tool calls, and whether the harness cut an open stream, for each request
// of `/smoke/deadline`.
const DEADLINE_CASES: Readonly<Record<string, {steps: string[]; isCut: boolean}>> = {
  [HOLD_FORCED_MARK]: {steps: ['1 read_file', '3 submit_answer answer call cut'], isCut: true},
  [HOLD_CALL_MARK]: {steps: ['2 submit_answer answer call cut'], isCut: true},
  'Your read ends late.': {steps: ['1 read_file', '2 submit_answer answer call'], isCut: false},
}

function checkDeadlineCase(result: Record<string, unknown>): string | null {
  const system = String(result.system)
  const answer = answerOf(result)
  const mark = Object.keys(DEADLINE_CASES).find((key) => system.includes(key))
  const expected = mark === undefined ? undefined : DEADLINE_CASES[mark]
  const last = callsWithSystem(system).at(-1)
  const isAnswerCallLast =
    last !== undefined &&
    isAnswerCall(last) &&
    sameTools(last.tools, ['submit_answer']) &&
    last.toolChoice === 'required' &&
    textOf(last.last?.content) === result.note
  const answered =
    expected !== undefined &&
    answer.status === 'done' &&
    answer.reason === 'ended by the caller' &&
    answer.answerCallWithoutReasoning === true &&
    answer.deadlineCut === expected.isCut &&
    sameJson(stepsOf(result.calls), expected.steps) &&
    closedStreams.has(system) === expected.isCut &&
    Number(result.durationMs) <= Number(result.deadlineMs) + MAX_ANSWER_AFTER_DEADLINE_MS
  return answered && isAnswerCallLast
    ? null
    : `${system} The deadline did not lead to the answer call: ${JSON.stringify({result, calls: callsWithSystem(system), closed: [...closedStreams]})}`
}

async function checkDeadline(): Promise<string | null> {
  const results = records(await get('/smoke/deadline'))
  // The close of a provider stream can reach the model server after the answer.
  await Bun.sleep(500)
  const problems = results.map(checkDeadlineCase).filter((problem) => problem !== null)
  if (results.length !== Object.keys(DEADLINE_CASES).length) {
    problems.push(`expected ${Object.keys(DEADLINE_CASES).length} requests`)
  }
  return problems.length === 0 ? null : `/smoke/deadline -> ${problems.join('; ')}`
}

const EMPTY_STOP_REASON = `finish reason stop, no text and no tool call, ${USAGE.completion_tokens} output tokens`

// The tool calls, the model calls, and the end of each request of
// `/smoke/empty-stop`.
const EMPTY_STOP_CASES: Readonly<
  Record<string, {steps: string[]; modelCalls: number; isAnswered: boolean}>
> = {
  [EMPTY_FIRST_MARK]: {
    steps: ['2 submit_answer answer call empty stop'],
    modelCalls: 2,
    isAnswered: true,
  },
  [TEXT_MARK]: {steps: [], modelCalls: 1, isAnswered: true},
  [EMPTY_MARK]: {steps: [], modelCalls: 2, isAnswered: false},
}

function checkEmptyStopCase(result: Record<string, unknown>): string | null {
  const system = String(result.system)
  const answer = answerOf(result)
  const mark = Object.keys(EMPTY_STOP_CASES).find((key) => system.includes(key))
  const expected = mark === undefined ? undefined : EMPTY_STOP_CASES[mark]
  const calls = callsWithSystem(system)
  const [first, second] = calls
  const isEmptyStop = mark !== TEXT_MARK
  const followsEmptyStop =
    !isEmptyStop ||
    (first !== undefined &&
      sameJson(first.caps, CAPS) &&
      second !== undefined &&
      isAnswerCall(second) &&
      sameTools(second.tools, ['submit_answer']) &&
      second.toolChoice === 'required' &&
      textOf(second.last?.content) === result.note)
  const ended = expected?.isAnswered
    ? answer.status === 'done' &&
      (isEmptyStop ? answer.reason === 'ended by the caller' : answer.text === ANSWER)
    : answer.status === 'unanswered' && String(answer.reason).includes(EMPTY_STOP_REASON)
  const isRight =
    expected !== undefined &&
    calls.length === expected.modelCalls &&
    followsEmptyStop &&
    ended &&
    answer.emptyStopCut === isEmptyStop &&
    answer.answerCallWithoutReasoning === isEmptyStop &&
    answer.deadlineCut === false &&
    sameJson(stepsOf(result.calls), expected.steps)
  return isRight
    ? null
    : `${system} The empty stop did not lead to the answer call: ${JSON.stringify({result, calls})}`
}

async function checkEmptyStop(): Promise<string | null> {
  const results = records(await get('/smoke/empty-stop'))
  const problems = results.map(checkEmptyStopCase).filter((problem) => problem !== null)
  if (results.length !== Object.keys(EMPTY_STOP_CASES).length) {
    problems.push(`expected ${Object.keys(EMPTY_STOP_CASES).length} requests`)
  }
  return problems.length === 0 ? null : `/smoke/empty-stop -> ${problems.join('; ')}`
}

async function checkModels(): Promise<string | null> {
  const [known, unknown] = records(await get('/smoke/models'))
  if (known === undefined || unknown === undefined) {
    return '/smoke/models -> expected two results'
  }
  const problem = checkAnswered('/smoke/models', known)
  if (problem !== null) {
    return problem
  }
  if (answerOf(known).model !== known.model) {
    return `/smoke/models -> another model answered: ${JSON.stringify(known)}`
  }
  const answer = answerOf(unknown)
  const namesModel = String(answer.reason).includes(String(unknown.model))
  return answer.status === 'unanswered' &&
    namesModel &&
    callsWithSystem(unknown.system).length === 0
    ? null
    : `/smoke/models -> an unknown model did not end the request: ${JSON.stringify(unknown)}`
}

// A request with tools whose model calls the first tool once and then answers.
// Without content, its callback fails.
function checkToolCase(result: Record<string, unknown>): string | null {
  const tools = Array.isArray(result.tools) ? result.tools.map(String) : []
  const system = String(result.system)
  const content = typeof result.content === 'string' ? result.content : undefined
  const answer = answerOf(result)
  const callsOfCase = callsWithSystem(system)
  const wrongTools = callsOfCase.find((call) => !sameTools(call.tools, tools))
  if (wrongTools !== undefined) {
    return `${system} The model got the tools ${JSON.stringify(wrongTools.tools)}`
  }
  const expectedCalls = [{name: tools.toSorted()[0], arguments: toolArguments(system), step: 1}]
  if (JSON.stringify(result.calls) !== JSON.stringify(expectedCalls)) {
    return `${system} The callback got ${JSON.stringify(result.calls)}`
  }
  if (content === undefined) {
    return answer.status === 'unanswered' && callsOfCase.length === 1
      ? null
      : `${system} A failed callback did not end the turn: ${JSON.stringify({answer, callsOfCase})}`
  }
  if (result.endTurn === true) {
    const ended =
      answer.status === 'done' &&
      answer.reason === 'ended by the caller' &&
      answer.toolCalls === 1 &&
      answer.outputTokens === USAGE.completion_tokens
    return ended && callsOfCase.length === 1
      ? null
      : `${system} The tool result did not end the turn: ${JSON.stringify({answer, callsOfCase})}`
  }
  const [, second] = callsOfCase
  if (
    callsOfCase.length !== 2 ||
    second?.last?.role !== 'tool' ||
    second.last.content !== content
  ) {
    return `${system} The tool result is not in the next model call: ${JSON.stringify(callsOfCase)}`
  }
  return answer.status === 'done' && answer.text === `done: ${content}` && answer.toolCalls === 1
    ? null
    : `${system} The harness did not answer: ${JSON.stringify(answer)}`
}

async function checkTools(): Promise<string | null> {
  const results = records(await get('/smoke/tools'))
  const problems = results.map(checkToolCase).filter((problem) => problem !== null)
  if (results.length === 0) {
    problems.push('no request ran')
  }
  return problems.length === 0 ? null : `/smoke/tools -> ${problems.join('; ')}`
}

async function checkOnlyTool(): Promise<string | null> {
  const result = await get('/smoke/only-tool')
  const {system, calls, answer} = isRecord(result) ? result : {}
  const [first, second, ...others] = callsWithSystem(system)
  const names = records(calls).map(({name, step}) => `${String(step)} ${String(name)}`)
  const ended =
    isRecord(answer) && answer.status === 'done' && answer.reason === 'ended by the caller'
  return ended &&
    others.length === 0 &&
    first?.toolChoice === undefined &&
    sameTools(first.tools, ['read_file', 'submit_answer']) &&
    second?.toolChoice === 'required' &&
    sameTools(second.tools, ['submit_answer']) &&
    JSON.stringify(names) === JSON.stringify(['1 read_file', '2 submit_answer'])
    ? null
    : `/smoke/only-tool -> the model call after the read was not answer-only: ${JSON.stringify({result, first, second, others})}`
}

// A swap that is lost, or OpenCode with the schema of the model, fails this.
async function checkModelParameters(): Promise<string | null> {
  const result = await get('/smoke/model-parameters')
  const {system, calls, answer, modelParameters} = isRecord(result) ? result : {}
  const [first, ...others] = callsWithSystem(system)
  const [call, ...otherCalls] = records(calls)
  const ended =
    isRecord(answer) && answer.status === 'done' && answer.reason === 'ended by the caller'
  return ended &&
    others.length === 0 &&
    otherCalls.length === 0 &&
    modelParameters !== undefined &&
    sameJson(first?.toolParameters, {submit_answer: modelParameters}) &&
    call?.name === 'submit_answer' &&
    call.arguments === toolArguments(String(system))
    ? null
    : `/smoke/model-parameters -> the model did not see the model parameters, or OpenCode refused the call: ${JSON.stringify({result, first, others})}`
}

// The calls of one model call can reach the callback in any order.
async function checkSteps(): Promise<string | null> {
  const result = await get('/smoke/steps')
  const {system, tools, calls, answer} = isRecord(result) ? result : {}
  const [first, second, third] = Array.isArray(tools) ? tools.map(String).toSorted() : []
  const steps = records(calls)
    .map(({name, step}) => `${String(step)} ${String(name)}`)
    .toSorted()
  const expected = [`1 ${first}`, `1 ${second}`, `2 ${third}`]
  const answered = isRecord(answer) && answer.status === 'done' && answer.toolCalls === 3
  return answered &&
    JSON.stringify(steps) === JSON.stringify(expected) &&
    callsWithSystem(system).length === 3
    ? null
    : `/smoke/steps -> the tool calls did not carry the steps ${JSON.stringify(expected)}: ${JSON.stringify(result)}`
}

async function checkConcurrent(): Promise<string | null> {
  mostOpenModelCalls = 0
  const results = records(await get('/smoke/concurrent'))
  const problems = results.map(checkToolCase).filter((problem) => problem !== null)
  if (results.length === 0) {
    problems.push('no request ran')
  }
  // Fewer means that the object ran some requests one after the other.
  if (mostOpenModelCalls < results.length) {
    problems.push(`only ${mostOpenModelCalls} of ${results.length} model calls were open at once`)
  }
  return problems.length === 0 ? null : `/smoke/concurrent -> ${problems.join('; ')}`
}

interface StorageSize {
  databaseBytes: number
  openCodeRows: number
}

async function getStorageSize(): Promise<StorageSize> {
  const size = await get('/smoke/storage')
  return {
    databaseBytes: isRecord(size) ? Number(size.databaseBytes) : Number.NaN,
    openCodeRows: isRecord(size) ? Number(size.openCodeRows) : Number.NaN,
  }
}

// SQLite keeps the free pages of removed sessions in the database file, so
// requests at the same time can make the file a little larger.
const MAX_DATABASE_GROWTH = 1.1

async function checkStorage(first: StorageSize): Promise<string | null> {
  const last = await getStorageSize()
  return last.openCodeRows === first.openCodeRows &&
    last.databaseBytes <= first.databaseBytes * MAX_DATABASE_GROWTH
    ? null
    : `/smoke/storage -> the requests left data behind: ${JSON.stringify({first, last})}`
}

// Only the requests with an answer tool have answer calls.
function checkCaps(): string | null {
  const uncapped = modelCalls.find((call) => !sameJson(call.caps, CAPS) && !isAnswerCall(call))
  const answerCalls = modelCalls.filter(isAnswerCall)
  if (answerCalls.length !== ANSWER_CALL_COUNT) {
    return `expected ${ANSWER_CALL_COUNT} answer calls, got ${JSON.stringify(answerCalls)}`
  }
  return uncapped === undefined
    ? null
    : `a model call did not have the caps ${JSON.stringify(CAPS)}: ${JSON.stringify(uncapped)}`
}

async function check(): Promise<string | null> {
  const problem = await checkPrompt()
  if (problem !== null) {
    return problem
  }
  const afterFirstRequest = await getStorageSize()
  return (
    (await checkCut()) ??
    (await checkModels()) ??
    (await checkTools()) ??
    (await checkAnswerCall()) ??
    (await checkDeadline()) ??
    (await checkEmptyStop()) ??
    (await checkOnlyTool()) ??
    (await checkSteps()) ??
    (await checkModelParameters()) ??
    (await checkConcurrent()) ??
    (await checkStorage(afterFirstRequest)) ??
    checkCaps()
  )
}

let exitCode = 0
try {
  if (await waitForReady()) {
    const problem = await check()
    if (problem === null) {
      console.log(
        'OK: the harness capped each model call, made one answer call after a cut, after an empty stop and at the deadline, answered with two models, ran the tools of many requests with their steps, limited a request to one tool, showed the model its own schema of a tool, and kept no session',
      )
    } else {
      console.error(`::error::smoke test failed — ${problem}`)
      exitCode = 1
    }
  } else {
    console.error(
      `::error::the Worker did not become ready on ${BASE_URL} within ${READY_TIMEOUT_MS}ms`,
    )
    exitCode = 1
  }
} finally {
  worker.kill()
  await Promise.race([worker.exited, Bun.sleep(3_000)])
  worker.kill('SIGKILL')
  await modelServer.stop(true)
}

process.exit(exitCode)
