### feat(harness-opencode): delete the data of a session after its answer

Each `ReviewAgent.ask` runs in its own OpenCode session. Before this change, the session stayed in
the SQLite database of the object after the answer, with the prompt, the tool results and the
answer. The prompt and the tool results hold code of the pull request. Now `ask` removes the session
through the session API of OpenCode after the answer, also when the request fails.

A new capability of the Lifecycle, `SessionCleanup`, removes each session that is in the database
when the object starts. Such a session has lost its caller, because only the memory of the object
holds the callbacks: for example, the object was evicted while a request ran. Its turn still stops
before the next model call, as before. `ask` now starts the Lifecycle itself, because a call through
Workers RPC does not start it.

The smoke test reads the database of the object after the first request and after all 16 requests.
OpenCode has the same number of rows, and the database has the same size. Without the removal, the
rows grow from 92 to 495. A local test also stopped the Worker while a request waited for its second
model call. After the restart, an alarm started the object within 20 seconds, and the object removed
the session with no new model call.

The object named `probe` has a session for each probe since 2026-11-18, 68 probes on 2026-12-05. The
first probe after the deploy removes them. In a local test, the first request on an object with 70
old sessions took 3.0 seconds, and the next request 1.1 seconds.
