import {z} from 'zod'
import {
  GitHubApiError,
  type GitHubRepository,
  type GitHubRequest,
  repositoryPath,
} from './github-api'
import {
  decodeBase64,
  loadRepositorySnapshot,
  type RepositoryEntry,
  type RepositorySnapshot,
  readGitBlob,
} from './repository-snapshot'
import {cutText} from './review-tools'

export const GUIDE_FILE_NAME = 'AGENTS.md'

// Each model call sends the guides again, so each guide stops at this many
// characters. The root guide of this repository has about 10,000.
export const MAX_GUIDE_CHARS = 12_000

// The guides are part of the same Workflow step result as the selected files,
// and Cloudflare keeps at most 1 MiB for each step result. V8 stores at most 2
// bytes for each character, so the guides use at most 100,000 bytes.
export const MAX_TOTAL_GUIDE_CHARS = 50_000

// Each lookup is one subrequest, and a Worker has a subrequest limit for each invocation.
export const MAX_GUIDE_LOOKUPS = 100

export interface Guide {
  path: string
  text: string
}

export interface GuidePathsParams {
  path: string
  exists: (path: string) => boolean
}

// The root guide and the guide nearest to the file, from the file's folder up.
export function guidePaths({path, exists}: GuidePathsParams): string[] {
  const nearest = folderGuidePaths(path).find(exists)
  return [GUIDE_FILE_NAME, ...(nearest === undefined ? [] : [nearest])].filter(exists)
}

function folderGuidePaths(path: string): string[] {
  const folders = path.split('/').slice(0, -1)
  return folders.map(
    (_, index) => `${folders.slice(0, folders.length - index).join('/')}/${GUIDE_FILE_NAME}`,
  )
}

export interface ReadGuidesParams {
  // Read at the base commit, so the pull request cannot change its own rules.
  snapshot: RepositorySnapshot | undefined
  paths: readonly string[]
}

// Returns the guide text by guide path, for each guide that applies to one of
// the paths. The root guide comes first, so the total limit never leaves it out.
export async function readGuides({
  snapshot,
  paths,
}: ReadGuidesParams): Promise<Record<string, string>> {
  if (snapshot === undefined) {
    return {}
  }
  const exists = (path: string) => snapshot.entries.get(path)?.type === 'blob'
  const guidePathSet = new Set(paths.flatMap((path) => guidePaths({path, exists})))
  const guides = await Promise.all(
    [...guidePathSet].map(async (path) => {
      const sha = snapshot.entries.get(path)?.sha ?? ''
      return [path, capGuide(new TextDecoder().decode(await snapshot.readBlob(sha)))] as const
    }),
  )
  let totalChars = 0
  return Object.fromEntries(
    guides.filter(([, text]) => {
      totalChars += text.length
      return totalChars <= MAX_TOTAL_GUIDE_CHARS
    }),
  )
}

interface LookUpGuidesParams {
  request: GitHubRequest
  repository: GitHubRepository
  baseSha: string
  paths: readonly string[]
}

export interface ReadBaseGuidesParams extends LookUpGuidesParams {
  // Before the last attempt a failure throws, so the step tries the read again.
  isLastAttempt: boolean
}

// The guides only add context. Without them the review still runs.
export async function readBaseGuides({
  request,
  repository,
  baseSha,
  paths,
  isLastAttempt,
}: ReadBaseGuidesParams): Promise<Record<string, string>> {
  return loadRepositorySnapshot({request, repository, commitSha: baseSha})
    .then((snapshot) => snapshot ?? lookUpGuides({request, repository, baseSha, paths}))
    .then((snapshot) => readGuides({snapshot, paths}))
    .catch((error: unknown) => {
      if (!isLastAttempt) {
        throw error
      }
      console.warn('Could not read the repository guides', {error: String(error)})
      return {}
    })
}

// A cut tree does not prove that a guide is missing, so this asks GitHub for each guide path.
async function lookUpGuides({
  request,
  repository,
  baseSha,
  paths,
}: LookUpGuidesParams): Promise<RepositorySnapshot> {
  const lookups = new Map<string, Promise<GuideFile | undefined>>()
  const lookUp = (guidePath: string) => {
    const lookup =
      lookups.get(guidePath) ?? lookUpGuideFile({request, repository, baseSha, guidePath})
    lookups.set(guidePath, lookup)
    return lookup
  }
  const leftOutGuidePaths = new Set<string>()
  const findNearestGuide = async (guidePathsUp: readonly string[]): Promise<void> => {
    if (guidePathsUp.length === 0) {
      return
    }
    const [guidePath, ...fartherGuidePaths] = guidePathsUp
    if (!lookups.has(guidePath) && lookups.size >= MAX_GUIDE_LOOKUPS) {
      leftOutGuidePaths.add(guidePath)
      return
    }
    if ((await lookUp(guidePath)) === undefined) {
      await findNearestGuide(fartherGuidePaths)
    }
  }
  await Promise.all([
    lookUp(GUIDE_FILE_NAME),
    ...paths.map((path) => findNearestGuide(folderGuidePaths(path))),
  ])
  if (leftOutGuidePaths.size > 0) {
    console.warn('Too many repository guide lookups', {lookupsLeftOut: leftOutGuidePaths.size})
  }
  const answers = await Promise.all(
    [...lookups].map(async ([path, lookup]) => ({path, file: await lookup})),
  )
  const files = answers.flatMap(({path, file}) => (file === undefined ? [] : [{...file, path}]))
  // Over 1 MB the contents endpoint gives no content, so readBlob uses the blob endpoint.
  const inlineBlobs = new Map(
    files
      .filter(({encoding}) => encoding === 'base64')
      .map(({sha, content}) => [sha, decodeBase64(content)]),
  )
  return {
    entries: new Map(
      files.map(({path, sha}): [string, RepositoryEntry] => [path, {type: 'blob', sha}]),
    ),
    readBlob: async (sha) => inlineBlobs.get(sha) ?? readGitBlob({request, repository, sha}),
  }
}

const guideFileSchema = z.object({
  type: z.literal('file'),
  sha: z.string(),
  content: z.string(),
  encoding: z.string(),
})

type GuideFile = z.infer<typeof guideFileSchema>

// GitHub gives a list for a folder. A submodule, or a symlink not to a file, has no content.
const contentsSchema = z.union([
  guideFileSchema,
  z.object({type: z.enum(['symlink', 'submodule'])}),
  z.array(z.unknown()),
])

interface LookUpGuideFileParams extends Omit<LookUpGuidesParams, 'paths'> {
  guidePath: string
}

async function lookUpGuideFile({
  request,
  repository,
  baseSha,
  guidePath,
}: LookUpGuideFileParams): Promise<GuideFile | undefined> {
  const encodedPath = guidePath
    .split('/')
    .map((name) => encodeURIComponent(name))
    .join('/')
  const answer = await request({
    path: `${repositoryPath(repository)}/contents/${encodedPath}?ref=${encodeURIComponent(baseSha)}`,
    schema: contentsSchema,
  }).catch((error: unknown) => {
    if (error instanceof GitHubApiError && error.status === 404) {
      return undefined
    }
    throw error
  })
  return answer === undefined || Array.isArray(answer) || answer.type !== 'file'
    ? undefined
    : answer
}

function capGuide(rawText: string): string {
  const text = rawText.trim()
  const shown = cutText(text, MAX_GUIDE_CHARS)
  const notShown = text.length - shown.length
  return notShown > 0 ? `${shown}\n(${notShown} more characters not shown)` : shown
}

export interface SelectGuidesParams {
  guides: Readonly<Record<string, string>>
  path: string
}

export function selectGuides({guides, path}: SelectGuidesParams): Guide[] {
  return guidePaths({path, exists: (guidePath) => Object.hasOwn(guides, guidePath)}).map(
    (guidePath) => ({path: guidePath, text: guides[guidePath]}),
  )
}
