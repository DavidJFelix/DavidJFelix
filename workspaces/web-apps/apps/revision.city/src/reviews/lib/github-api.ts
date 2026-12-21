import * as z from 'zod'
import type {Fetch} from './openrouter'
import type {PullRequestFile} from './review-chunks'

export interface GitHubRepository {
  owner: string
  name: string
}

export interface GitHubRequestParams<Result> {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  // The path below https://api.github.com, with its query string.
  path: string
  body?: unknown
  schema: z.ZodType<Result>
}

export type GitHubRequest = <Result>(params: GitHubRequestParams<Result>) => Promise<Result>

export interface CreateGitHubRequestParams {
  // Absent for anonymous reads of public repositories.
  token?: () => Promise<string>
  fetch?: Fetch
}

const GITHUB_API_URL = 'https://api.github.com'

export class GitHubApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function createGitHubRequest({
  token,
  fetch: fetchImpl = fetch,
}: CreateGitHubRequestParams): GitHubRequest {
  return async ({method = 'GET', path, body, schema}) => {
    const headers: Record<string, string> = {
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      // GitHub rejects requests without a user agent.
      'user-agent': 'revision.city',
    }
    if (token) {
      headers.authorization = `Bearer ${await token()}`
    }
    if (body !== undefined) {
      headers['content-type'] = 'application/json'
    }
    const response = await fetchImpl(`${GITHUB_API_URL}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : {body: JSON.stringify(body)}),
    })
    if (!response.ok) {
      throw new GitHubApiError(
        response.status,
        `GitHub returned ${response.status} for ${method} ${path}: ${await response.text()}`,
      )
    }
    return schema.parse(await response.json())
  }
}

export function repositoryPath({owner, name}: GitHubRepository): string {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`
}

const PAGE_SIZE = 100

export interface ListAllPagesParams<Item> {
  request: GitHubRequest
  path: string
  pageSchema: z.ZodType<Item[]>
  maxPages: number
}

export function listAllPages<Item>(params: ListAllPagesParams<Item>): Promise<Item[]> {
  return listPagesFrom({...params, page: 1})
}

async function listPagesFrom<Item>({
  request,
  path,
  pageSchema,
  maxPages,
  page,
}: ListAllPagesParams<Item> & {page: number}): Promise<Item[]> {
  const separator = path.includes('?') ? '&' : '?'
  const batch = await request({
    path: `${path}${separator}per_page=${PAGE_SIZE}&page=${page}`,
    schema: pageSchema,
  })
  return batch.length < PAGE_SIZE || page >= maxPages
    ? batch
    : [...batch, ...(await listPagesFrom({request, path, pageSchema, maxPages, page: page + 1}))]
}

export interface PullRequestParams {
  request: GitHubRequest
  repository: GitHubRepository
  pullNumber: number
}

const pullRequestSchema = z.object({
  state: z.string(),
  head: z.object({sha: z.string()}),
})

export interface PullRequestState {
  open: boolean
  headSha: string
}

export async function getPullRequest({
  request,
  repository,
  pullNumber,
}: PullRequestParams): Promise<PullRequestState> {
  const pull = await request({
    path: `${repositoryPath(repository)}/pulls/${pullNumber}`,
    schema: pullRequestSchema,
  })
  return {open: pull.state === 'open', headSha: pull.head.sha}
}

const pullRequestDetailsSchema = z.object({
  title: z.string(),
  body: z.string().nullable(),
  base: z.object({
    sha: z.string(),
    ref: z.string(),
    repo: z.object({default_branch: z.string()}),
  }),
})

export interface PullRequestDetails {
  title: string
  // Empty when the pull request has no description.
  description: string
  // The current commit of the base branch.
  baseSha: string
  // Anyone who can push a branch can make it the base, so only the default
  // branch has the maintainers' rules.
  baseIsDefaultBranch: boolean
}

export async function getPullRequestDetails({
  request,
  repository,
  pullNumber,
}: PullRequestParams): Promise<PullRequestDetails> {
  const pull = await request({
    path: `${repositoryPath(repository)}/pulls/${pullNumber}`,
    schema: pullRequestDetailsSchema,
  })
  return {
    title: pull.title,
    description: pull.body ?? '',
    baseSha: pull.base.sha,
    baseIsDefaultBranch: pull.base.ref === pull.base.repo.default_branch,
  }
}

const pullRequestFileSchema = z.object({
  filename: z.string(),
  status: z.enum(['added', 'removed', 'modified', 'renamed', 'copied', 'changed', 'unchanged']),
  patch: z.string().optional(),
})

const pullRequestFilePageSchema = z.array(pullRequestFileSchema)

// GitHub lists at most 3000 files for a pull request.
const MAX_FILE_PAGES = 30

export async function listPullRequestFiles({
  request,
  repository,
  pullNumber,
}: PullRequestParams): Promise<PullRequestFile[]> {
  const files = await listAllPages({
    request,
    path: `${repositoryPath(repository)}/pulls/${pullNumber}/files`,
    pageSchema: pullRequestFilePageSchema,
    maxPages: MAX_FILE_PAGES,
  })
  return files.map(({filename, status, patch}) => ({path: filename, status, patch}))
}
