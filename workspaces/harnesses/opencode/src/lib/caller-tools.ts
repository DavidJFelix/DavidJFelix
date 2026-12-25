// The caller sends the system prompt with each request, and can send tool
// definitions and a callback. OpenCode shows the model only these tools, and
// the callback runs each tool call on the side of the caller.

import {
  answerCallOptions,
  capModelCall,
  type HookMessage,
  type JsonSchema,
  latestReplyCut,
  type ModelCallOptions,
  requireToolCall,
  withAnswerNote,
  withModelParameters,
} from './model-call'
import {watchReply} from './watch-reply'

export interface ToolDefinition {
  name: string
  description: string
  parameters: JsonSchema
  // The model sees this schema in place of `parameters`, and OpenCode still
  // checks the arguments against `parameters`.
  modelParameters?: JsonSchema
}

export interface ToolCall {
  name: string
  // The arguments as JSON text.
  arguments: string
  // The model call that made the tool call, from 1.
  step: number
  // Set on the tool calls of the answer call without reasoning.
  answerCallWithoutReasoning?: true
  // Set after the harness cut a model call at the answer deadline.
  deadlineCut?: true
  // Set after the harness read an empty stop as a cut reply.
  emptyStopCut?: true
}

export interface ToolResult {
  content: string
  // OpenCode gets the content as the tool result. Then the request ends with no
  // more model calls, and its answer is `done` with the reason `ENDED_BY_CALLER`.
  endTurn?: true
  // From the next model call on, the model can call only this tool, and must
  // call it.
  onlyTool?: string
}

export interface ReviewAgentRequest {
  prompt: string
  // Replaces the whole system prompt of OpenCode.
  system: string
  // An OpenRouter model id. Without it, the default model of the harness
  // answers.
  model?: string
  // A request without tools needs no callback and no step limit.
  tools?: readonly ToolDefinition[]
  // A function stub of Workers RPC. Put the error of a failed tool in
  // `content`: a rejection ends the turn as a failure.
  runTool?: (call: ToolCall) => Promise<ToolResult>
  // The most model calls in one request.
  maxSteps?: number
  // A cut reply with no tool call, or a cut inside a call of this tool, makes the
  // next model call the one answer call. It has no reasoning, only this tool, and
  // a required tool call. Except in the answer call, a reply that ends with
  // finish reason `stop` and has no text and no tool call is a cut reply.
  // The request ends at a second cut or when the answer call does not end the turn.
  answerTool?: AnswerTool
  // Milliseconds from the start of the request, for a request with an answer
  // tool. At this time the harness cuts the model call that runs, except the
  // answer call. The next model call is the answer call, also when no model
  // call runs.
  answerDeadlineMs?: number
}

export interface AnswerTool {
  name: string
  // The user message of the answer call.
  note: string
}

// A request while its caller waits for the answer.
export type LiveRequest = Omit<ReviewAgentRequest, 'prompt' | 'model'> & {
  // Epoch milliseconds.
  startedAt: number
  modelCalls: number
  isTurnEnded?: true
  onlyTool?: string
  answerCallWithoutReasoning?: true
  // The hook ended the request at a cut reply, so the answer names the tokens of the cut.
  endedByCut?: true
  // OpenRouter sends the usage at the end of the stream, so the usage of the
  // answer leaves out the cut call.
  deadlineCut?: true
  // The harness read an empty stop as a cut reply.
  emptyStopCut?: true
  // The answer call ended with an empty stop, so the request has no answer.
  answerCallEmptyStop?: true
}

interface ToolSet {
  tools: readonly ToolDefinition[]
  maxSteps?: number
}

export const REVIEW_AGENT_ID = 'review'

export const ENDED_BY_CALLER = 'ended by the caller'

// The answer of the request names the output tokens of the cut in place of this.
export const CUT_REPLY_REASON = 'The provider cut the model reply (finish reason length).'

export const NO_ANSWER_REASON = 'The answer call without reasoning did not end the turn.'

// Throws when the harness cannot run the request.
export function toLiveRequest({
  system,
  tools,
  runTool,
  maxSteps,
  answerTool,
  answerDeadlineMs,
}: ReviewAgentRequest): LiveRequest {
  if ((tools?.length ?? 0) > 0 && runTool === undefined) {
    throw new Error('The request has tools but no runTool, so the harness cannot run a tool call.')
  }
  return {
    system,
    tools,
    runTool,
    maxSteps,
    answerTool,
    answerDeadlineMs,
    startedAt: Date.now(),
    modelCalls: 0,
  }
}

// The answer call itself has no deadline.
function answerDeadline({
  answerTool,
  answerDeadlineMs,
  startedAt,
  answerCallWithoutReasoning,
}: LiveRequest): number | undefined {
  return answerTool === undefined ||
    answerDeadlineMs === undefined ||
    answerCallWithoutReasoning === true
    ? undefined
    : startedAt + answerDeadlineMs
}

// OpenCode sets up one instance for each key, and the sessions with the same
// key share it. A session without a live request gets the key without tools.
export const toToolSetKey = (request?: LiveRequest): string =>
  JSON.stringify({tools: request?.tools ?? [], maxSteps: request?.maxSteps} satisfies ToolSet)

export interface CallerTool {
  name: string
  description: string
  input: JsonSchema
  // Without this, OpenCode lets the model call the tool only from JavaScript
  // in its `execute` tool.
  options: {codemode: false}
  execute: (input: unknown, context: {sessionID: string}) => Promise<{content: string}>
}

interface ToolEditor {
  list(): readonly {id: string}[]
  remove(id: string): void
  add(tool: CallerTool): void
}

interface AgentEditor {
  update(id: string, update: (agent: {steps?: number}) => void): void
}

export interface ContextEvent {
  readonly sessionID: string
  system: {type: 'text'; text: string}[]
  messages: readonly HookMessage[]
  options: ModelCallOptions
  tools: Record<string, {description: string; input: unknown}>
}

export interface HttpRequestEvent {
  readonly sessionID: string
  request: Request
}

export interface HttpResponseEvent {
  readonly sessionID: string
  response: Response
}

export interface SessionHookEvents {
  context: ContextEvent
  'http.request': HttpRequestEvent
  'http.response': HttpResponseEvent
}

// The part of the plugin context of OpenCode that the plugin uses.
export interface CallerToolsContext {
  tool: {transform: (edit: (editor: ToolEditor) => void) => Promise<unknown>}
  agent: {transform: (edit: (editor: AgentEditor) => void) => Promise<unknown>}
  session: {
    hook: <Name extends keyof SessionHookEvents>(
      name: Name,
      callback: (event: SessionHookEvents[Name]) => Promise<void> | void,
    ) => Promise<unknown>
  }
}

export interface CallerToolsPlugin {
  id: string
  setup: (context: CallerToolsContext) => Promise<void>
}

export interface CallerToolsPluginParams {
  toolSetKey: string
  // The live requests by session id. The plugin counts the model calls of each
  // request, removes the request of a session whose callback fails, and marks
  // the request whose callback ends the turn or names the only tool. It also
  // marks the answer call, the end at a cut, the cut at the deadline, and an
  // empty stop.
  requests: Map<string, LiveRequest>
}

export function callerToolsPlugin({
  toolSetKey,
  requests,
}: CallerToolsPluginParams): CallerToolsPlugin {
  const {tools, maxSteps}: ToolSet = JSON.parse(toolSetKey)
  const modelParameters = new Map(
    tools.flatMap(({name, modelParameters: schema}) =>
      schema === undefined ? [] : [[name, schema] as const],
    ),
  )
  const callerTool = ({name, description, parameters}: ToolDefinition): CallerTool => ({
    name,
    description,
    input: parameters,
    options: {codemode: false},
    execute: async (input, {sessionID}) => {
      const request = requests.get(sessionID)
      if (request?.runTool === undefined) {
        throw new Error(`The caller of session ${sessionID} is gone.`)
      }
      try {
        const {content, endTurn, onlyTool} = await request.runTool({
          name,
          arguments: JSON.stringify(input),
          step: request.modelCalls,
          ...(request.answerCallWithoutReasoning === true
            ? {answerCallWithoutReasoning: true}
            : {}),
          ...(request.deadlineCut === true ? {deadlineCut: true} : {}),
          ...(request.emptyStopCut === true ? {emptyStopCut: true} : {}),
        })
        // A tool call at the same time can fail and remove the request.
        const live = requests.get(sessionID)
        if (live !== undefined) {
          requests.set(sessionID, {
            ...live,
            ...(endTurn === true ? {isTurnEnded: endTurn} : {}),
            ...(onlyTool === undefined ? {} : {onlyTool}),
          })
        }
        return {content}
      } catch (error) {
        requests.delete(sessionID)
        throw error
      }
    },
  })
  return {
    id: 'caller-tools',
    setup: async ({tool, agent, session}) => {
      await tool.transform((editor) => {
        for (const {id} of editor.list()) {
          editor.remove(id)
        }
        for (const definition of tools) {
          editor.add(callerTool(definition))
        }
      })
      if (maxSteps !== undefined) {
        await agent.transform((editor) => {
          editor.update(REVIEW_AGENT_ID, (info) => {
            info.steps = maxSteps
          })
        })
      }
      // OpenCode runs this hook before each model call. A session without a
      // live request stops here, so OpenCode makes no model call whose answer
      // nobody reads.
      await session.hook('context', (event) => {
        const request = requests.get(event.sessionID)
        if (request === undefined) {
          throw new Error(`The caller of session ${event.sessionID} is gone.`)
        }
        if (request.isTurnEnded === true) {
          throw new Error(`The caller ended the turn of session ${event.sessionID}.`)
        }
        const isCut = latestReplyCut(event.messages, request.answerTool?.name)
        if (
          isCut &&
          (request.answerTool === undefined || request.answerCallWithoutReasoning === true)
        ) {
          requests.set(event.sessionID, {...request, endedByCut: true})
          throw new Error(CUT_REPLY_REASON)
        }
        if (request.answerCallWithoutReasoning === true) {
          throw new Error(NO_ANSWER_REASON)
        }
        const deadline = answerDeadline(request)
        const isLate = deadline !== undefined && Date.now() >= deadline
        const answerTool = isCut || isLate ? request.answerTool : undefined
        requests.set(event.sessionID, {
          ...request,
          modelCalls: request.modelCalls + 1,
          ...(answerTool === undefined
            ? {}
            : {answerCallWithoutReasoning: true, onlyTool: answerTool.name}),
        })
        event.system = [{type: 'text', text: request.system}]
        event.options =
          answerTool === undefined ? capModelCall(event.options) : answerCallOptions(event.options)
        if (answerTool !== undefined) {
          event.messages = withAnswerNote(event.messages, answerTool.note)
        }
        const onlyTool = answerTool?.name ?? request.onlyTool
        if (onlyTool !== undefined) {
          event.tools = Object.fromEntries(
            Object.entries(event.tools).filter(([name]) => name === onlyTool),
          )
        }
      })
      await session.hook('http.request', async (event) => {
        event.request = await withModelParameters(event.request, modelParameters)
        if (requests.get(event.sessionID)?.onlyTool !== undefined) {
          event.request = await requireToolCall(event.request)
        }
      })
      await session.hook('http.response', (event) => {
        const request = requests.get(event.sessionID)
        if (request?.answerTool === undefined) {
          return
        }
        const mark = (fields: Partial<LiveRequest>) => () => {
          const live = requests.get(event.sessionID)
          if (live !== undefined) {
            requests.set(event.sessionID, {...live, ...fields})
          }
        }
        const isAnswerCall = request.answerCallWithoutReasoning === true
        event.response = watchReply({
          response: event.response,
          endsAt: answerDeadline(request),
          onCut: mark({deadlineCut: true}),
          isCut: !isAnswerCall,
          onEmptyStop: mark(isAnswerCall ? {answerCallEmptyStop: true} : {emptyStopCut: true}),
        })
      })
    },
  }
}
