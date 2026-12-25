import type {ReviewAgentRequest, ToolCall, ToolDefinition} from './lib/caller-tools'
import type {ReviewAgent, ReviewAgentEnv} from './review-agent'

// The Durable Object class must be a named export of the main module.
export {ReviewAgent} from './review-agent'

interface Env extends ReviewAgentEnv {
  // Only the smoke test sets this (bin/smoke.ts).
  SMOKE_TEST?: string
}

// Gives `ctx.exports.ReviewAgent` the type of the Durable Object class.
declare global {
  namespace Cloudflare {
    interface GlobalProps {
      mainModule: {ReviewAgent: typeof ReviewAgent}
      durableNamespaces: 'ReviewAgent'
    }
  }
}

const SMOKE_PROMPT = 'Reply with the one word: ready'

const SMOKE_SYSTEM = 'You answer the smoke test.'

// A model in the model list of OpenCode that is not the default model.
const SMOKE_MODEL = 'deepseek/deepseek-v4-pro'

const UNKNOWN_MODEL = 'smoke/no-such-model'

// The local model server cuts the reply to a request with this system prompt.
const CUT_SYSTEM = 'You answer the smoke test. The cap cuts your reply.'

// The local model server makes two tool calls in the first model call of a
// request with this system prompt, and one in the second.
const STEPS_SYSTEM = 'You answer the smoke test. Call two tools at once.'

const ONLY_TOOL_SYSTEM = 'You answer the smoke test. Read, then submit.'

const MODEL_PARAMETERS_SYSTEM = 'You answer the smoke test. The model sees another schema.'

// The arguments of the local model server do not match this schema.
const ANSWER_SHAPE = {
  type: 'object',
  properties: {findings: {type: 'array', items: {type: 'object'}}},
  required: ['findings'],
}

// The local model server cuts the first reply of the first request and the
// first tool call of the second, and every reply of the third.
const ANSWER_CALL_SYSTEMS = [
  'You answer the smoke test. The cap cuts your first reply.',
  'You answer the smoke test. The cap cuts your first tool call.',
  'You answer the smoke test with an answer tool. The cap cuts your reply.',
]

// The local model server ends the first reply of the first request with
// reasoning only and finish reason `stop`, and every reply of the third. The
// second request gets a text answer.
const EMPTY_STOP_SYSTEMS = [
  'You answer the smoke test. Your first reply is empty.',
  'You answer the smoke test. Your reply is text.',
  'You answer the smoke test. Your replies are empty.',
]

const ANSWER_TOOL = {
  name: 'submit_answer',
  note: 'The other tools are off now. Call submit_answer.',
}

const CONCURRENT_REQUESTS = 10

const ANSWER_DEADLINE_MS = 3_000

const LATE_MS = 100

// The local model server keeps the stream of the forced call of the first
// request open, and the stream of the first model call of the second, in the
// middle of a read_file call. The tool callback of the third answers after the
// deadline.
const DEADLINE_SYSTEMS = [
  'You answer the smoke test. Your forced call does not end.',
  'You answer the smoke test. Your first tool call does not end.',
  'You answer the smoke test. Your read ends late.',
] as const

// Each case is one request with one tool, and all of them run at the same time
// in one Durable Object. The callback of the case without content fails, as the
// callback of a caller that is gone. The tool result of `submit_answer` ends the
// turn.
const SMOKE_TOOL_CASES: readonly {tool: string; content?: string; endTurn?: true}[] = [
  {tool: 'list_directory', content: 'a.ts\nb.ts'},
  {tool: 'read_file', content: 'L1 export {}'},
  {tool: 'read_definition', content: undefined},
  {tool: 'submit_answer', content: 'The answer is in.', endTurn: true},
]

const PATH_PARAMETERS = {
  type: 'object',
  properties: {path: {type: 'string'}},
  required: ['path'],
  additionalProperties: false,
}

const smokeTool = (name: string): ToolDefinition => ({
  name,
  description: `The ${name} tool of the smoke test.`,
  parameters: PATH_PARAMETERS,
})

const REVIEW_READ_TOOLS = ['list_directory', 'read_file', 'read_definition'].map(smokeTool)

type Agent = DurableObjectStub<ReviewAgent>

interface AskAndRecordCallsParams {
  agent: Agent
  request: Omit<ReviewAgentRequest, 'runTool'>
  // The tool result. Without it, the callback fails.
  content?: string
  endTurn?: true
}

async function askAndRecordCalls({agent, request, content, endTurn}: AskAndRecordCallsParams) {
  const calls: ToolCall[] = []
  const answer = await agent.ask({
    ...request,
    runTool: async (call) => {
      calls.push(call)
      if (content === undefined) {
        throw new Error('The smoke test callback fails.')
      }
      return {content, endTurn}
    },
  })
  const tools = request.tools?.map(({name}) => name) ?? []
  return {system: request.system, tools, content, endTurn, calls, answer}
}

// Each request has its own system prompt, so the smoke test can tell the model
// calls of the requests apart.
const askWithoutTools = (agent: Agent, model?: string) => {
  const system = `${SMOKE_SYSTEM} Model: ${model ?? 'default'}.`
  return agent
    .ask({prompt: SMOKE_PROMPT, system, model})
    .then((answer) => ({system, model, answer}))
}

const askWithCutReply = (agent: Agent) =>
  agent
    .ask({prompt: SMOKE_PROMPT, system: CUT_SYSTEM})
    .then((answer) => ({system: CUT_SYSTEM, answer}))

const askWithModels = (agent: Agent) =>
  Promise.all([askWithoutTools(agent, SMOKE_MODEL), askWithoutTools(agent, UNKNOWN_MODEL)])

const askWithTools = (agent: Agent) =>
  Promise.all(
    SMOKE_TOOL_CASES.map(({tool, content, endTurn}) =>
      askAndRecordCalls({
        agent,
        request: {
          prompt: `Call ${tool} once, then answer.`,
          system: `You review with the ${tool} tool.`,
          tools: [smokeTool(tool)],
          maxSteps: 4,
        },
        content,
        endTurn,
      }),
    ),
  )

const askAtOnce = (agent: Agent) =>
  Promise.all(
    Array.from({length: CONCURRENT_REQUESTS}, (_, index) =>
      askAndRecordCalls({
        agent,
        request: {
          prompt: 'Call one tool once, then answer.',
          system: `You review request ${index}.`,
          tools: REVIEW_READ_TOOLS,
          maxSteps: 4,
        },
        content: `result of request ${index}`,
      }),
    ),
  )

const askInSteps = (agent: Agent) =>
  askAndRecordCalls({
    agent,
    request: {
      prompt: 'Call two tools, then one more, then answer.',
      system: STEPS_SYSTEM,
      tools: REVIEW_READ_TOOLS,
      maxSteps: 4,
    },
    content: 'a.ts',
  })

// The result of the read names submit_answer as the only tool, so the next
// model call must call it.
async function askWithOnlyTool(agent: Agent) {
  const calls: ToolCall[] = []
  const tools = [smokeTool('read_file'), smokeTool('submit_answer')]
  const answer = await agent.ask({
    prompt: 'Read a file, then submit the answer.',
    system: ONLY_TOOL_SYSTEM,
    tools,
    maxSteps: 4,
    runTool: async (call) => {
      calls.push(call)
      return call.name === 'submit_answer'
        ? {content: 'The answer is in.', endTurn: true}
        : {content: 'L1 export {}', onlyTool: 'submit_answer'}
    },
  })
  return {system: ONLY_TOOL_SYSTEM, calls, answer}
}

// OpenCode checks the arguments against `parameters`, so the callback gets the
// call only if OpenCode does not use the schema that the model sees.
const askWithModelParameters = (agent: Agent) =>
  askAndRecordCalls({
    agent,
    request: {
      prompt: 'Submit the answer.',
      system: MODEL_PARAMETERS_SYSTEM,
      tools: [{...smokeTool('submit_answer'), modelParameters: ANSWER_SHAPE}],
      maxSteps: 4,
    },
    content: 'The answer is in.',
    endTurn: true,
  }).then((result) => ({...result, modelParameters: ANSWER_SHAPE}))

// Each request gets at most one answer call.
const askWithAnswerTool = (agent: Agent, systems: readonly string[]) =>
  Promise.all(
    systems.map((system) =>
      askAndRecordCalls({
        agent,
        request: {
          prompt: 'Read a file, then submit the answer.',
          system,
          tools: [smokeTool('read_file'), smokeTool('submit_answer')],
          maxSteps: 4,
          answerTool: ANSWER_TOOL,
        },
        content: 'The answer is in.',
        endTurn: true,
      }).then((result) => ({...result, note: ANSWER_TOOL.note})),
    ),
  )

async function askWithDeadline(agent: Agent, system: string) {
  const calls: ToolCall[] = []
  const startedAt = Date.now()
  const answer = await agent.ask({
    prompt: 'Read a file, then submit the answer.',
    system,
    tools: [smokeTool('read_file'), smokeTool('submit_answer')],
    maxSteps: 4,
    answerTool: ANSWER_TOOL,
    answerDeadlineMs: ANSWER_DEADLINE_MS,
    runTool: async (call) => {
      calls.push(call)
      if (call.name === 'submit_answer') {
        return {content: 'The answer is in.', endTurn: true}
      }
      if (system === DEADLINE_SYSTEMS[2]) {
        await scheduler.wait(startedAt + ANSWER_DEADLINE_MS + LATE_MS - Date.now())
        return {content: 'L1 export {}'}
      }
      return {content: 'L1 export {}', onlyTool: 'submit_answer'}
    },
  })
  return {
    system,
    note: ANSWER_TOOL.note,
    calls,
    answer,
    deadlineMs: ANSWER_DEADLINE_MS,
    durationMs: Date.now() - startedAt,
  }
}

const askWithDeadlines = (agent: Agent) =>
  Promise.all(DEADLINE_SYSTEMS.map((system) => askWithDeadline(agent, system)))

// The Worker has no public host, so only the smoke test reaches this handler.
export default {
  async fetch(request, env, ctx) {
    if (env.SMOKE_TEST !== 'true') {
      return new Response('Not found', {status: 404})
    }
    const agent = ctx.exports.ReviewAgent.getByName('smoke')
    switch (new URL(request.url).pathname) {
      case '/smoke':
        return Response.json(await askWithoutTools(agent))
      case '/smoke/cut':
        return Response.json(await askWithCutReply(agent))
      case '/smoke/models':
        return Response.json(await askWithModels(agent))
      case '/smoke/tools':
        return Response.json(await askWithTools(agent))
      case '/smoke/answer-call':
        return Response.json(await askWithAnswerTool(agent, ANSWER_CALL_SYSTEMS))
      case '/smoke/empty-stop':
        return Response.json(await askWithAnswerTool(agent, EMPTY_STOP_SYSTEMS))
      case '/smoke/deadline':
        return Response.json(await askWithDeadlines(agent))
      case '/smoke/only-tool':
        return Response.json(await askWithOnlyTool(agent))
      case '/smoke/model-parameters':
        return Response.json(await askWithModelParameters(agent))
      case '/smoke/steps':
        return Response.json(await askInSteps(agent))
      case '/smoke/concurrent':
        return Response.json(await askAtOnce(agent))
      case '/smoke/storage':
        return Response.json(await agent.storageSize())
      default:
        return new Response('Not found', {status: 404})
    }
  },
} satisfies ExportedHandler<Env>
