import {DurableObject} from 'cloudflare:workers'
import {OpenCodeHarness} from 'agents/harness/opencode'
import {Lifecycle} from 'agents/lifecycle'
import {
  callerToolsPlugin,
  ENDED_BY_CALLER,
  type LiveRequest,
  REVIEW_AGENT_ID,
  type ReviewAgentRequest,
  toLiveRequest,
  toToolSetKey,
} from './lib/caller-tools'
import {
  countToolCalls,
  cutReason,
  emptyStopReason,
  type ReviewAgentAnswer,
  runError,
  summarizeUsage,
} from './lib/review-agent-answer'
import {SessionCleanup} from './session-cleanup'

const PROVIDER_ID = 'openrouter'

const DEFAULT_MODEL = {providerID: PROVIDER_ID, id: 'deepseek/deepseek-v4.1-flash-1214'}

// OpenRouter models that are newer than the model list in the OpenCode
// package. OpenCode refuses a model that is not in its list, so each one must
// be here until a new OpenCode package lists it.
const NEWER_MODELS = {
  [DEFAULT_MODEL.id]: {
    name: 'DeepSeek V4.1 Flash 1214',
    family: 'deepseek-flash',
    capabilities: {tools: true, input: ['text', 'image'], output: ['text'], temperature: true},
    limit: {context: 1_048_576, output: 393_216},
  },
}

export interface ReviewAgentEnv {
  // A Worker secret. Without it, OpenRouter refuses each model call.
  OPENROUTER_API_KEY?: string
  // Only the smoke test sets this, to send the model calls to its local server.
  OPENROUTER_BASE_URL?: string
}

// OpenCode runs in this Durable Object and keeps its sessions in the SQLite
// database of the object.
export class ReviewAgent extends DurableObject<ReviewAgentEnv> {
  // Only memory holds the callbacks. After an eviction this map is empty, so a
  // session that OpenCode continues has no live request.
  private readonly requests = new Map<string, LiveRequest>()

  private readonly harness = new OpenCodeHarness({
    opencode: async ({storage}) => {
      // OpenCode is most of the Worker. The build puts it in modules of its own.
      // They compile at this first import, not at Worker start, where
      // Cloudflare allows 1 second.
      const {OpenCodeWorkerd} = await import('@opencode/sdk/workerd')
      return OpenCodeWorkerd.create({
        storage,
        config: {
          default_agent: REVIEW_AGENT_ID,
          agents: {
            // OpenCode names each session with a second, small model of the
            // same provider. A review has no use for the name.
            title: {disabled: true},
            // The deny rule turns off Code Mode: the `execute` tool, which runs
            // JavaScript with `fetch`.
            [REVIEW_AGENT_ID]: {
              mode: 'primary',
              permissions: [{action: 'execute', resource: '*', effect: 'deny'}],
            },
          },
          providers: {
            openrouter: {
              settings: {
                apiKey: this.env.OPENROUTER_API_KEY,
                ...(this.env.OPENROUTER_BASE_URL ? {baseURL: this.env.OPENROUTER_BASE_URL} : {}),
              },
              models: NEWER_MODELS,
            },
          },
        },
        // OpenCode reads the model list in its package. It does not download a
        // newer list from models.dev.
        models: {fetch: false},
        instances: {
          key: (session) => toToolSetKey(this.requests.get(session.id)),
          configure: (key) => ({
            plugins: [callerToolsPlugin({toolSetKey: key, requests: this.requests})],
          }),
        },
      })
    },
    defaults: {model: DEFAULT_MODEL, agent: REVIEW_AGENT_ID},
  })

  private readonly sessionCleanup = new SessionCleanup(this.harness)

  private readonly lifecycle: Lifecycle<ReviewAgentEnv>

  constructor(ctx: DurableObjectState, env: ReviewAgentEnv) {
    super(ctx, env)
    // After an eviction, the Lifecycle starts the object again, and
    // `SessionCleanup` removes the sessions of the evicted object.
    this.lifecycle = Lifecycle.install(this).use(this.harness).use(this.sessionCleanup)
  }

  async ask(request: ReviewAgentRequest): Promise<ReviewAgentAnswer> {
    const live = toLiveRequest(request)
    // A fetch or an alarm starts the Lifecycle, but a call through Workers RPC
    // does not.
    await this.lifecycle.start()
    const model = request.model ?? DEFAULT_MODEL.id
    const session = await this.harness.sessions.create()
    this.requests.set(session.id, live)
    try {
      if (model !== DEFAULT_MODEL.id) {
        await session.setModel({providerID: PROVIDER_ID, id: model})
      }
      const {status, text, reason, messages} = await session.prompt(request.prompt)
      const ended = this.requests.get(session.id)
      const isAnswerCall = ended?.answerCallWithoutReasoning === true
      return {
        ...(ended?.isTurnEnded === true
          ? {status: 'done', reason: ENDED_BY_CALLER}
          : ended?.answerCallEmptyStop === true
            ? {status: 'unanswered', text, reason: emptyStopReason(messages)}
            : {
                status,
                text,
                reason:
                  ended?.endedByCut === true
                    ? cutReason({messages, isAnswerCall})
                    : (runError(messages) ?? reason),
              }),
        model,
        toolCalls: countToolCalls(messages),
        answerCallWithoutReasoning: isAnswerCall,
        deadlineCut: ended?.deadlineCut === true,
        emptyStopCut: ended?.emptyStopCut === true,
        ...summarizeUsage(messages),
      }
    } finally {
      this.requests.delete(session.id)
      await this.sessionCleanup.remove(session.id)
    }
  }

  // Only the smoke test calls this.
  storageSize(): {databaseBytes: number; openCodeRows: number} {
    const {sql} = this.ctx.storage
    const tables = sql
      .exec<{name: string}>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .toArray()
      .map(({name}) => name)
      .filter((name) => name.startsWith('opencode_'))
    const openCodeRows = tables
      .map((name) => sql.exec<{rows: number}>(`SELECT count(*) AS rows FROM "${name}"`).one().rows)
      .reduce((total, rows) => total + rows, 0)
    return {databaseBytes: sql.databaseSize, openCodeRows}
  }
}
