import {type OpenCodeHarness, ROOT_SESSION} from 'agents/harness/opencode'
import {LifecycleCapability} from 'agents/lifecycle'

// Removes sessions with all their messages, so that the database of the object
// keeps no prompt and no tool result after an answer.
export class SessionCleanup extends LifecycleCapability {
  readonly #harness: OpenCodeHarness

  constructor(harness: OpenCodeHarness) {
    super('session-cleanup')
    this.#harness = harness
  }

  // Only the memory of the object holds the callers of its sessions. Thus each
  // session in the database at the start of the object has no caller. OpenCode
  // can continue its turn, but the turn stops before the next model call.
  async onStart(): Promise<void> {
    const sessions = await this.#harness.sessions.list()
    await Promise.all(sessions.filter(({id}) => id !== ROOT_SESSION).map(({id}) => this.remove(id)))
  }

  // Also removes a session while its turn runs.
  async remove(session: string): Promise<void> {
    const opencode = await this.#harness.opencode()
    await opencode.sessions.remove({sessionID: session})
  }
}
