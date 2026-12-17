// The caller sends the system prompt with each request, and can send tool
// definitions and a callback. OpenCode shows the model only these tools, and
// the callback runs each tool call on the side of the caller.

import {
  CUT_REPLY_REASON,
  capModelCall,
  continuesCutReply,
  type ModelCallOptions,
  requireToolCall,
} from './model-call'

type JsonSchema = Readonly<Record<string, unknown>>

export interface ToolDefinition {
  name: string
  description: string
  parameters: JsonSchema
}

export interface ToolCall {
  name: string
  // The arguments as JSON text.
  arguments: string
  // The model call that made the tool call, from 1.
  step: number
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
}

// A request while its caller waits for the answer.
export type LiveRequest = Omit<ReviewAgentRequest, 'prompt' | 'model'> & {
  modelCalls: number
  isTurnEnded?: true
  onlyTool?: string
}

interface ToolSet {
  tools: readonly ToolDefinition[]
  maxSteps?: number
}

export const REVIEW_AGENT_ID = 'review'

export const ENDED_BY_CALLER = 'ended by the caller'

// Throws when the harness cannot run the request.
export function toLiveRequest({system, tools, runTool, maxSteps}: ReviewAgentRequest): LiveRequest {
  if ((tools?.length ?? 0) > 0 && runTool === undefined) {
    throw new Error('The request has tools but no runTool, so the harness cannot run a tool call.')
  }
  return {system, tools, runTool, maxSteps, modelCalls: 0}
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
  messages: readonly {role: string}[]
  options: ModelCallOptions
  tools: Record<string, {description: string; input: unknown}>
}

export interface HttpRequestEvent {
  readonly sessionID: string
  request: Request
}

export interface SessionHookEvents {
  context: ContextEvent
  'http.request': HttpRequestEvent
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
  // the request whose callback ends the turn or names the only tool.
  requests: Map<string, LiveRequest>
}

export function callerToolsPlugin({
  toolSetKey,
  requests,
}: CallerToolsPluginParams): CallerToolsPlugin {
  const {tools, maxSteps}: ToolSet = JSON.parse(toolSetKey)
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
        if (continuesCutReply(event.messages)) {
          throw new Error(CUT_REPLY_REASON)
        }
        requests.set(event.sessionID, {...request, modelCalls: request.modelCalls + 1})
        event.system = [{type: 'text', text: request.system}]
        event.options = capModelCall(event.options)
        const {onlyTool} = request
        if (onlyTool !== undefined) {
          event.tools = Object.fromEntries(
            Object.entries(event.tools).filter(([name]) => name === onlyTool),
          )
        }
      })
      await session.hook('http.request', async (event) => {
        if (requests.get(event.sessionID)?.onlyTool !== undefined) {
          event.request = await requireToolCall(event.request)
        }
      })
    },
  }
}
