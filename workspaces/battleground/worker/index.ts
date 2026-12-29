// Serves the game files that bin/deploy.ts uploads to R2: the wasm module and
// the files under assets/. Cloudflare serves all other paths from dist/ as
// static assets, before this Worker runs.

// The parts of R2Bucket and R2Object that the Worker uses.
export interface GameFileHead {
  readonly httpEtag: string
  writeHttpMetadata(headers: Headers): void
}

export interface GameFile extends GameFileHead {
  readonly body: ReadableStream
}

export interface GameFiles {
  get(key: string): Promise<GameFile | null>
  head(key: string): Promise<GameFileHead | null>
}

export interface Env {
  readonly GAME_FILES: GameFiles
  // The bucket folder of a pull request preview. The live Worker does not set it.
  readonly GAME_FILES_PREFIX?: string
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', {status: 405, headers: {allow: 'GET, HEAD'}})
  }
  const path = decodeURIComponent(new URL(request.url).pathname.slice(1))
  const key = `${env.GAME_FILES_PREFIX ?? ''}${path}`
  const file: (GameFileHead & {readonly body?: ReadableStream}) | null =
    request.method === 'HEAD' ? await env.GAME_FILES.head(key) : await env.GAME_FILES.get(key)
  if (file === null) {
    return new Response('Not found', {status: 404})
  }
  // The deploy stores the content type and the cache policy on each object.
  const headers = new Headers({etag: file.httpEtag})
  file.writeHttpMetadata(headers)
  return new Response(file.body, {headers})
}

export default {fetch: handleRequest}
