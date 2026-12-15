// The caller sends the system prompt with each request, and can send tool
// definitions and a callback. OpenCode shows the model only these tools, and
// the callback runs each tool call on the side of the caller.

import {
  CUT_REPLY_REASON,
  capModelCall,
  continuesCutReply,
  type ModelCallOptions,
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
}

export interface ToolResult {
  content: string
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
  // `content`: a rejection ends the turn.
  runTool?: (call: ToolCall) => Promise<ToolResult>
  // The most model calls in one request.
  maxSteps?: number
}

// A request while its caller waits for the answer.
export type LiveRequest = Omit<ReviewAgentRequest, 'prompt' | 'model'>

interface ToolSet {
  tools: readonly ToolDefinition[]
  maxSteps?: number
}

export const REVIEW_AGENT_ID = 'review'

// Throws when the harness cannot run the request.
export function toLiveRequest({system, tools, runTool, maxSteps}: ReviewAgentRequest): LiveRequest {
  if ((tools?.length ?? 0) > 0 && runTool === undefined) {
    throw new Error('The request has tools but no runTool, so the harness cannot run a tool call.')
  }
  return {system, tools, runTool, maxSteps}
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
  execute: (input: unknown, context: {sessionID: string}) => Promise<ToolResult>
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
}

// The part of the plugin context of OpenCode that the plugin uses.
export interface CallerToolsContext {
  tool: {transform: (edit: (editor: ToolEditor) => void) => Promise<unknown>}
  agent: {transform: (edit: (editor: AgentEditor) => void) => Promise<unknown>}
  session: {
    hook: (name: 'context', callback: (event: ContextEvent) => void) => Promise<unknown>
  }
}

export interface CallerToolsPlugin {
  id: string
  setup: (context: CallerToolsContext) => Promise<void>
}

export interface CallerToolsPluginParams {
  toolSetKey: string
  // The live requests by session id. The plugin removes the request of a
  // session whose callback fails.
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
      const runTool = requests.get(sessionID)?.runTool
      if (runTool === undefined) {
        throw new Error(`The caller of session ${sessionID} is gone.`)
      }
      try {
        return await runTool({name, arguments: JSON.stringify(input)})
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
        if (continuesCutReply(event.messages)) {
          throw new Error(CUT_REPLY_REASON)
        }
        event.system = [{type: 'text', text: request.system}]
        event.options = capModelCall(event.options)
      })
    },
  }
}
