import {expect, test, vi} from 'vitest'
import {createGitHubRequest} from './github-api'
import type {Fetch} from './openrouter'
import {
  GUIDE_FILE_NAME,
  guidePaths,
  MAX_GUIDE_CHARS,
  MAX_GUIDE_LOOKUPS,
  MAX_TOTAL_GUIDE_CHARS,
  readBaseGuides,
  readGuides,
  selectGuides,
} from './repository-guides'
import type {RepositoryEntry, RepositorySnapshot} from './repository-snapshot'

const fakeSnapshot = (files: Record<string, string>): RepositorySnapshot => ({
  entries: new Map<string, RepositoryEntry>([
    ['', {type: 'tree', sha: 'root'}],
    ['src', {type: 'tree', sha: 'src'}],
    ...Object.keys(files).map((path): [string, RepositoryEntry] => [
      path,
      {type: 'blob', sha: path},
    ]),
  ]),
  readBlob: async (sha) => new TextEncoder().encode(files[sha]),
})

test('guidePaths gives the root guide and only the nearest folder guide', () => {
  const existing = new Set(['AGENTS.md', 'apps/AGENTS.md', 'apps/web/AGENTS.md'])
  const exists = (path: string) => existing.has(path)

  expect(guidePaths({path: 'apps/web/src/a.ts', exists})).toEqual([
    'AGENTS.md',
    'apps/web/AGENTS.md',
  ])
  expect(guidePaths({path: 'apps/b.ts', exists})).toEqual(['AGENTS.md', 'apps/AGENTS.md'])
  expect(guidePaths({path: 'a.ts', exists})).toEqual(['AGENTS.md'])
})

test('guidePaths gives the nearest folder guide when the root has none', () => {
  expect(guidePaths({path: 'apps/b.ts', exists: (path) => path === 'apps/AGENTS.md'})).toEqual([
    'apps/AGENTS.md',
  ])
})

test('readGuides reads each guide that applies to a path once', async () => {
  const snapshot = fakeSnapshot({
    'AGENTS.md': ' Use bun.\n',
    'src/AGENTS.md': 'Test each export.',
    'docs/AGENTS.md': 'Not read.',
  })

  const guides = await readGuides({snapshot, paths: ['src/a.ts', 'src/b.ts', 'c.ts']})

  expect(guides).toEqual({'AGENTS.md': 'Use bun.', 'src/AGENTS.md': 'Test each export.'})
})

test('readGuides keeps the root guide and stops at the total character limit', async () => {
  const fullGuides = Math.floor(MAX_TOTAL_GUIDE_CHARS / MAX_GUIDE_CHARS)
  const folders = Array.from({length: fullGuides + 1}, (_, index) => `f${index}`)
  const snapshot = fakeSnapshot({
    'AGENTS.md': 'Root.',
    ...Object.fromEntries(
      folders.map((folder) => [`${folder}/AGENTS.md`, 'a'.repeat(MAX_GUIDE_CHARS)]),
    ),
  })

  const guides = await readGuides({snapshot, paths: folders.map((folder) => `${folder}/a.ts`)})

  expect(Object.keys(guides)).toEqual([
    'AGENTS.md',
    ...folders.slice(0, fullGuides).map((folder) => `${folder}/AGENTS.md`),
  ])
})

test('readGuides does not take a folder named like a guide', async () => {
  const snapshot = fakeSnapshot({})
  const entries = new Map(snapshot.entries).set(GUIDE_FILE_NAME, {type: 'tree', sha: 'folder'})

  expect(await readGuides({snapshot: {...snapshot, entries}, paths: ['a.ts']})).toEqual({})
})

test('readGuides gives no guides without a snapshot', async () => {
  expect(await readGuides({snapshot: undefined, paths: ['a.ts']})).toEqual({})
})

test('readGuides stops a guide at the character limit and counts what it leaves out', async () => {
  const snapshot = fakeSnapshot({'AGENTS.md': 'a'.repeat(MAX_GUIDE_CHARS + 5)})

  const guides = await readGuides({snapshot, paths: ['a.ts']})

  expect(guides['AGENTS.md']).toBe(`${'a'.repeat(MAX_GUIDE_CHARS)}\n(5 more characters not shown)`)
})

test('selectGuides gives the guides of a path in order, root first', () => {
  const guides = {'src/AGENTS.md': 'Test each export.', 'AGENTS.md': 'Use bun.'}

  expect(selectGuides({guides, path: 'src/a.ts'})).toEqual([
    {path: 'AGENTS.md', text: 'Use bun.'},
    {path: 'src/AGENTS.md', text: 'Test each export.'},
  ])
  expect(selectGuides({guides: {}, path: 'src/a.ts'})).toEqual([])
})

const MAX_INLINE_BYTES = 1024 * 1024
const CONTENTS_PATH = '/repos/acme/repo/contents/'

const base64 = (text: string) => btoa(text).replace(/.{60}/g, '$&\n')

interface FakeGitHubParams {
  filesByCommit: Record<string, Record<string, string>>
  isTreeCut: boolean
  contentsOverrides?: Record<string, () => Response>
}

// The contents answers have the shapes that `gh api` gave for this repository on 2026-12-18.
const fakeGitHub = ({filesByCommit, isTreeCut, contentsOverrides = {}}: FakeGitHubParams) => {
  const filesAt = (commit: string) => {
    const files = filesByCommit[commit]
    if (files === undefined) {
      throw new Error(`Unexpected commit: ${commit}`)
    }
    return files
  }
  const foldersAt = (commit: string) =>
    Object.keys(filesAt(commit)).flatMap((path) =>
      path
        .split('/')
        .slice(0, -1)
        .map((_, index, names) => names.slice(0, index + 1).join('/')),
    )
  const blobSha = (commit: string, path: string) =>
    `${commit}-${Object.keys(filesAt(commit)).indexOf(path)}`
  const fetchStub = vi.fn<Fetch>(async (url) => {
    const {pathname, searchParams} = new URL(url)
    const [, route = '', name = ''] =
      /^\/repos\/acme\/repo\/(git\/trees|git\/blobs|contents)\/(.+)$/.exec(pathname) ?? []
    const target = decodeURIComponent(name)
    if (route === 'git/trees') {
      const tree = [
        ...foldersAt(target).map((path) => ({path, type: 'tree', sha: 'folder'})),
        ...Object.keys(filesAt(target)).map((path) => ({
          path,
          type: 'blob',
          sha: blobSha(target, path),
        })),
      ]
      return Response.json({sha: 'tree', truncated: isTreeCut, tree})
    }
    if (route === 'git/blobs') {
      const [commit, index] = target.split('-')
      return Response.json({
        content: base64(Object.values(filesAt(commit))[Number(index)]),
        encoding: 'base64',
      })
    }
    const override = contentsOverrides[target]
    if (override !== undefined) {
      return override()
    }
    const commit = searchParams.get('ref') ?? ''
    const text = filesAt(commit)[target]
    if (text !== undefined) {
      const isInline = text.length <= MAX_INLINE_BYTES
      return Response.json({
        type: 'file',
        path: target,
        sha: blobSha(commit, target),
        size: text.length,
        content: isInline ? base64(text) : '',
        encoding: isInline ? 'base64' : 'none',
      })
    }
    if (foldersAt(commit).includes(target)) {
      return Response.json([{type: 'file', path: `${target}/a.ts`}])
    }
    return Response.json({message: 'Not Found', status: '404'}, {status: 404})
  })
  const contentsUrls = () =>
    fetchStub.mock.calls
      .map(([url]) => new URL(url))
      .filter(({pathname}) => pathname.startsWith(CONTENTS_PATH))
  return {
    fetchStub,
    contentsUrls,
    contentsPaths: () =>
      contentsUrls().map(({pathname}) => decodeURIComponent(pathname.slice(CONTENTS_PATH.length))),
    read: (paths: readonly string[], isLastAttempt = false) =>
      readBaseGuides({
        request: createGitHubRequest({fetch: fetchStub}),
        repository: {owner: 'acme', name: 'repo'},
        baseSha: 'base',
        paths,
        isLastAttempt,
      }),
  }
}

test('readBaseGuides gives the same guides for a cut tree as for the full tree', async () => {
  const files = {
    'AGENTS.md': ' Use bun.\n',
    'src/AGENTS.md': 'Test each export.',
    'src/lib/AGENTS.md': 'Keep functions pure.',
    'tools/AGENTS.md/notes.md': 'A folder with the name of a guide.',
    'docs/AGENTS.md': 'Not read.',
  }
  const paths = ['src/lib/a.ts', 'src/b.ts', 'tools/AGENTS.md/c.ts', 'new/d.ts']

  const fullTree = await fakeGitHub({filesByCommit: {base: files}, isTreeCut: false}).read(paths)
  const cutTree = await fakeGitHub({filesByCommit: {base: files}, isTreeCut: true}).read(paths)

  expect(Object.entries(cutTree)).toEqual(Object.entries(fullTree))
  expect(fullTree).toEqual({
    'AGENTS.md': 'Use bun.',
    'src/lib/AGENTS.md': 'Keep functions pure.',
    'src/AGENTS.md': 'Test each export.',
  })
})

test('readBaseGuides makes no direct read when the tree is full', async () => {
  const github = fakeGitHub({filesByCommit: {base: {'AGENTS.md': 'Use bun.'}}, isTreeCut: false})

  expect(await github.read(['src/a.ts'])).toEqual({'AGENTS.md': 'Use bun.'})
  expect(github.contentsUrls()).toEqual([])
})

test('readBaseGuides on a cut tree stops the walk up at the nearest guide', async () => {
  const github = fakeGitHub({
    filesByCommit: {base: {'src/AGENTS.md': 'Farther.', 'src/lib/AGENTS.md': 'Nearest.'}},
    isTreeCut: true,
  })

  expect(await github.read(['src/lib/a.ts'])).toEqual({'src/lib/AGENTS.md': 'Nearest.'})
  expect(github.contentsPaths()).toEqual(['AGENTS.md', 'src/lib/AGENTS.md'])
})

test('readBaseGuides on a cut tree asks for each guide path once for 10 files in 4 folders', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const github = fakeGitHub({
    filesByCommit: {base: {'AGENTS.md': 'Use bun.', 'src/AGENTS.md': 'Test each export.'}},
    isTreeCut: true,
  })
  const paths = ['src/lib', 'src/ui', 'docs', 'bin'].flatMap((folder) =>
    ['a', 'b', 'c'].map((name) => `${folder}/${name}.ts`),
  )

  const guides = await github.read(paths.slice(0, 10))

  expect(guides).toEqual({'AGENTS.md': 'Use bun.', 'src/AGENTS.md': 'Test each export.'})
  expect(github.contentsPaths().toSorted()).toEqual([
    'AGENTS.md',
    'bin/AGENTS.md',
    'docs/AGENTS.md',
    'src/AGENTS.md',
    'src/lib/AGENTS.md',
    'src/ui/AGENTS.md',
  ])
  expect(github.fetchStub).toHaveBeenCalledTimes(7)
  expect(warn).not.toHaveBeenCalled()
})

test('readBaseGuides on a cut tree gives no guides when no guide exists', async () => {
  const github = fakeGitHub({filesByCommit: {base: {'src/a.ts': 'code'}}, isTreeCut: true})

  expect(await github.read(['src/a.ts', 'new/b.ts'])).toEqual({})
  expect(github.contentsPaths()).toEqual(['AGENTS.md', 'src/AGENTS.md', 'new/AGENTS.md'])
})

test('readBaseGuides on a cut tree reads the guides of the base commit', async () => {
  const github = fakeGitHub({
    filesByCommit: {base: {'AGENTS.md': 'Base rules.'}, head: {'AGENTS.md': 'Head rules.'}},
    isTreeCut: true,
  })

  expect(await github.read(['a.ts'])).toEqual({'AGENTS.md': 'Base rules.'})
  expect(github.contentsUrls().map(({searchParams}) => searchParams.get('ref'))).toEqual(['base'])
})

test('readBaseGuides on a cut tree encodes a space and a # in a guide path', async () => {
  const github = fakeGitHub({filesByCommit: {base: {'a b#c/AGENTS.md': 'Odd.'}}, isTreeCut: true})

  expect(await github.read(['a b#c/d.ts'])).toEqual({'a b#c/AGENTS.md': 'Odd.'})
  expect(github.contentsUrls()[1].href).toBe(
    'https://api.github.com/repos/acme/repo/contents/a%20b%23c/AGENTS.md?ref=base',
  )
})

test('readBaseGuides on a cut tree reads a guide over 1 MB from the blob endpoint', async () => {
  const github = fakeGitHub({
    filesByCommit: {base: {'AGENTS.md': 'a'.repeat(MAX_INLINE_BYTES + 1)}},
    isTreeCut: true,
  })

  const guides = await github.read(['a.ts'])

  expect(guides['AGENTS.md']).toBe(
    `${'a'.repeat(MAX_GUIDE_CHARS)}\n(${MAX_INLINE_BYTES + 1 - MAX_GUIDE_CHARS} more characters not shown)`,
  )
  expect(github.fetchStub.mock.calls.at(-1)?.[0]).toBe(
    'https://api.github.com/repos/acme/repo/git/blobs/base-0',
  )
})

test('readBaseGuides on a cut tree does not take a symlink as a guide', async () => {
  const github = fakeGitHub({
    filesByCommit: {base: {'AGENTS.md': 'Use bun.'}},
    isTreeCut: true,
    contentsOverrides: {
      'src/AGENTS.md': () => Response.json({type: 'symlink', target: '../docs', sha: 'link'}),
    },
  })

  expect(await github.read(['src/a.ts'])).toEqual({'AGENTS.md': 'Use bun.'})
})

test('readBaseGuides on a cut tree keeps the root guide and the asked paths and warns once past the lookup limit', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const folders = Array.from({length: MAX_GUIDE_LOOKUPS + 1}, (_, index) => `f${index}`)
  const github = fakeGitHub({
    filesByCommit: {
      base: {
        'AGENTS.md': 'Root.',
        ...Object.fromEntries(folders.map((folder) => [`${folder}/AGENTS.md`, folder])),
      },
    },
    isTreeCut: true,
  })

  const guides = await github.read([...folders.map((folder) => `${folder}/a.ts`), 'f0/b.ts'])

  expect(github.contentsUrls()).toHaveLength(MAX_GUIDE_LOOKUPS)
  expect(Object.keys(guides)).toEqual([
    'AGENTS.md',
    ...folders.slice(0, MAX_GUIDE_LOOKUPS - 1).map((folder) => `${folder}/AGENTS.md`),
  ])
  expect(selectGuides({guides, path: `${folders.at(-1)}/a.ts`})).toEqual([
    {path: 'AGENTS.md', text: 'Root.'},
  ])
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn).toHaveBeenCalledWith('Too many repository guide lookups', {lookupsLeftOut: 2})
})

test('readBaseGuides on a cut tree throws a server error before the last attempt and gives no guides on it', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const github = fakeGitHub({
    filesByCommit: {base: {'AGENTS.md': 'Use bun.'}},
    isTreeCut: true,
    contentsOverrides: {'src/AGENTS.md': () => new Response('Server Error', {status: 500})},
  })

  await expect(github.read(['src/a.ts'])).rejects.toMatchObject({status: 500})
  expect(warn).not.toHaveBeenCalled()
  expect(await github.read(['src/a.ts'], true)).toEqual({})
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn).toHaveBeenCalledWith('Could not read the repository guides', {
    error: expect.stringContaining('GitHub returned 500'),
  })
})
