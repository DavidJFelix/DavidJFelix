import type {ChangeTypes} from '@pierre/diffs'

import {
  assertWithinJSONBound,
  getExpansionFailure,
  MAX_EXPANDED_FILE_BYTES,
} from './diff-file-expansion'
import {type GitHubAuthOptions, resolveGitHubAuth, withSetCookieHeaders} from './github-auth'
import {loadGitHubDiffFiles} from './github-diff-file-server'
import {isNullish} from './nullish'

const CACHE_CONTROL = 'no-store'
const CHANGE_TYPES = new Set<ChangeTypes>([
  'change',
  'deleted',
  'new',
  'rename-changed',
  'rename-pure',
])

type GitHubDiffFileRequestOptions = Pick<
  GitHubAuthOptions,
  'credentials' | 'fetch' | 'readAccounts'
>

// Expands a diff entry into full old/new file contents via the GitHub API so
// the viewer can show unchanged context lines. Requires a signed-in GitHub
// session; the token comes from the account session that the HttpOnly cookie
// names, never from the client request itself.
export async function handleGitHubDiffFileRequest(
  request: Request,
  options: GitHubDiffFileRequestOptions = {},
): Promise<Response> {
  const params = new URL(request.url).searchParams
  const path = params.get('path')
  const name = params.get('name')
  const type = parseChangeType(params.get('type'))
  const prevName = params.get('prevName') ?? undefined

  if (isNullish(path) || isNullish(name) || isNullish(type)) {
    return createJSONResponse(
      {error: 'path, name, and supported type parameters are required.'},
      {status: 400},
    )
  }

  const auth = await resolveGitHubAuth(request, options)
  const token = auth.session?.accessToken
  if (isNullish(token)) {
    return withSetCookieHeaders(
      createJSONResponse(
        {error: 'GitHub file expansion requires signing in with GitHub.'},
        {status: 401},
      ),
      auth.setCookieHeaders,
    )
  }

  try {
    const files = await loadGitHubDiffFiles(
      {name, path, prevName, type},
      {fetch: options.fetch, maxFileBytes: MAX_EXPANDED_FILE_BYTES, token, tokenSource: 'request'},
    )
    assertWithinJSONBound(files)
    return withSetCookieHeaders(createJSONResponse(files), auth.setCookieHeaders)
  } catch (error) {
    const failure = getExpansionFailure({error, fileName: name})
    return withSetCookieHeaders(
      createJSONResponse({error: failure.message}, {status: failure.status}),
      auth.setCookieHeaders,
    )
  }
}

function parseChangeType(value: string | null): ChangeTypes | undefined {
  if (isNullish(value)) {
    return undefined
  }
  return CHANGE_TYPES.has(value as ChangeTypes) ? (value as ChangeTypes) : undefined
}

function createJSONResponse(body: unknown, options: {status?: number} = {}): Response {
  return Response.json(body, {
    status: options.status ?? 200,
    headers: {
      'Cache-Control': CACHE_CONTROL,
      Vary: 'Cookie',
    },
  })
}
