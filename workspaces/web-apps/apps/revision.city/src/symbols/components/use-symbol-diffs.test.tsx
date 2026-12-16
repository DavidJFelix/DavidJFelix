import {act, cleanup, renderHook, waitFor} from '@testing-library/react'
import {HttpResponse, type HttpResponseResolver, http, type PathParams} from 'msw'
import {setupServer} from 'msw/node'
import {expect, type Mock, onTestFinished, test, vi} from 'vitest'

import type {SymbolDiffRequest} from '@/symbols/lib/symbol-diff-client'
import {useSymbolDiffs} from './use-symbol-diffs'

const ENDPOINT = '/api/diffs/symbol-diff'

const REQUESTS: readonly SymbolDiffRequest[] = [
  {itemId: 'item-1', name: 'src/a.ts', type: 'change'},
  {itemId: 'item-2', name: 'src/b.ts', type: 'change'},
]

interface SymbolDiffBody {
  files: {itemId: string; name: string}[]
  path: string
}

type SymbolDiffResolver = HttpResponseResolver<PathParams, SymbolDiffBody>

const server = setupServer()
server.listen({onUnhandledFrame: 'error'})

function serveSymbolDiffs(resolver: SymbolDiffResolver): Mock<SymbolDiffResolver> {
  const respond = vi.fn<SymbolDiffResolver>(resolver)
  server.use(http.post(ENDPOINT, respond))
  onTestFinished(() => {
    server.resetHandlers()
  })
  return respond
}

function ndjson(lines: unknown[]): Response {
  return HttpResponse.text(lines.map((line) => `${JSON.stringify(line)}\n`).join(''))
}

function modifiedGreet(file: {itemId: string; name: string}) {
  return {
    itemId: file.itemId,
    name: file.name,
    diff: {
      path: file.name,
      language: 'typescript',
      changes: [{type: 'modified', kind: 'function', name: 'greet', qualifiedName: 'greet'}],
      summary: {added: 0, deleted: 0, modified: 1, moved: 0, renamed: 0},
    },
  }
}

const GREET_DECLARATIONS = {
  oldDeclaration: 'function greet(name: string)',
  newDeclaration: 'function greet(name: string, loud: boolean)',
}

function modifiedGreetWithDeclarations(file: {itemId: string; name: string}) {
  const result = modifiedGreet(file)
  const [change] = result.diff.changes
  return {...result, diff: {...result.diff, changes: [{...change, ...GREET_DECLARATIONS}]}}
}

const GREET_BODY_HASH = '0f3c2a91'

function addedGreetWithBodyHash(file: {itemId: string; name: string}) {
  const result = modifiedGreet(file)
  const [change] = result.diff.changes
  return {
    ...result,
    diff: {
      ...result.diff,
      changes: [{...change, type: 'added', bodyHash: GREET_BODY_HASH}],
      summary: {...result.diff.summary, added: 1, modified: 0},
    },
  }
}

function modifiedGreetNowExported(file: {itemId: string; name: string}) {
  const result = modifiedGreet(file)
  const [change] = result.diff.changes
  return {
    ...result,
    diff: {...result.diff, changes: [{...change, isExported: true, exportChange: 'gained'}]},
  }
}

// Reports one modified function for every file named in the request body.
const modifiedGreetPerFile: SymbolDiffResolver = async ({request}) => {
  const body = await request.json()
  return ndjson(body.files.map(modifiedGreet))
}

function mountHook(enabled: boolean) {
  const hook = renderHook(
    ({requests}) => useSymbolDiffs({enabled, requests, sourcePath: 'o/r/pull/1'}),
    {initialProps: {requests: REQUESTS}},
  )
  onTestFinished(cleanup)
  return hook
}

// Mounts with the tab open and waits for every file to reach a final status.
async function mountSettled() {
  const hook = mountHook(true)
  await waitFor(() => {
    const statuses = hook.result.current.entries.map((entry) => entry.status)
    expect(statuses).toHaveLength(REQUESTS.length)
    expect(statuses).not.toContain('pending')
    expect(statuses).not.toContain('loading')
  })
  return hook
}

// Lets any request the hook might have started reach the server, since a
// never-made request is not something waitFor can wait for.
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
  })
}

test('fetches nothing until the symbols tab asks for it', async () => {
  const respond = serveSymbolDiffs(modifiedGreetPerFile)

  const {result} = mountHook(false)

  await settle()
  expect(respond).not.toHaveBeenCalled()
  expect(result.current.entries).toEqual([])
})

test('reads every file over a single request once the tab is open', async () => {
  const respond = serveSymbolDiffs(modifiedGreetPerFile)

  const {result} = await mountSettled()

  // One streamed request covers the batch, rather than one request per file.
  expect(respond).toHaveBeenCalledTimes(1)
  expect(result.current.entries.map((entry) => entry.status)).toEqual(['ready', 'ready'])
  expect(result.current.loadedCount).toBe(2)
})

test('reports the change list for each file it read', async () => {
  serveSymbolDiffs(modifiedGreetPerFile)

  const {result} = await mountSettled()

  expect(result.current.entries[0]?.diff?.changes).toMatchObject([
    {type: 'modified', qualifiedName: 'greet'},
  ])
})

test('keeps the declarations of each change as the route sent them', async () => {
  serveSymbolDiffs(async ({request}) => {
    const body = await request.json()
    return ndjson(body.files.map(modifiedGreetWithDeclarations))
  })

  const {result} = await mountSettled()

  const [change] = result.current.entries[0]?.diff?.changes ?? []
  expect(change?.oldDeclaration).toBe(GREET_DECLARATIONS.oldDeclaration)
  expect(change?.newDeclaration).toBe(GREET_DECLARATIONS.newDeclaration)
})

test('keeps the body hash of an added change as the route sent it', async () => {
  serveSymbolDiffs(async ({request}) => {
    const body = await request.json()
    return ndjson(body.files.map(addedGreetWithBodyHash))
  })

  const {result} = await mountSettled()

  const [change] = result.current.entries[0]?.diff?.changes ?? []
  expect(change?.bodyHash).toBe(GREET_BODY_HASH)
})

test('keeps the export change of a change as the route sent it', async () => {
  serveSymbolDiffs(async ({request}) => {
    const body = await request.json()
    return ndjson(body.files.map(modifiedGreetNowExported))
  })

  const {result} = await mountSettled()

  const [change] = result.current.entries[0]?.diff?.changes ?? []
  expect(change?.exportChange).toBe('gained')
})

test('marks a file that could not be read without failing the rest', async () => {
  serveSymbolDiffs(() =>
    ndjson([
      {itemId: 'item-1', name: 'src/a.ts', error: 'GitHub rate limit exceeded.'},
      {
        itemId: 'item-2',
        name: 'src/b.ts',
        diff: {
          path: 'src/b.ts',
          language: 'typescript',
          changes: [],
          summary: {added: 0, deleted: 0, modified: 0, moved: 0, renamed: 0},
        },
      },
    ]),
  )

  const {result} = await mountSettled()

  expect(result.current.entries.map((entry) => entry.status)).toEqual(['error', 'ready'])
  expect(result.current.entries[0]?.error).toContain('rate limit')
})

test('marks the whole batch when the request itself fails', async () => {
  serveSymbolDiffs(() => new HttpResponse(null, {status: 502}))

  const {result} = await mountSettled()

  expect(result.current.entries.map((entry) => entry.status)).toEqual(['error', 'error'])
})

test('marks a file that the stream did not answer as not read', async () => {
  serveSymbolDiffs(() => ndjson([modifiedGreet({itemId: 'item-1', name: 'src/a.ts'})]))

  const {result} = await mountSettled()

  expect(result.current.entries.map((entry) => entry.status)).toEqual(['ready', 'error'])
  expect(result.current.entries[1]?.error).toBe('No result for this file.')
})

test('asks again only for the files that failed', async () => {
  const askedFor: string[][] = []
  serveSymbolDiffs(async ({request}) => {
    const body = await request.json()
    askedFor.push(body.files.map((file) => file.itemId))
    return ndjson(
      body.files.map((file) =>
        askedFor.length === 1 && file.itemId === 'item-1'
          ? {itemId: file.itemId, name: file.name, error: 'GitHub rate limit exceeded.'}
          : modifiedGreet(file),
      ),
    )
  })
  const {result} = await mountSettled()
  expect(result.current.entries.map((entry) => entry.status)).toEqual(['error', 'ready'])

  act(() => {
    result.current.retry()
  })

  await waitFor(() => {
    expect(result.current.entries.map((entry) => entry.status)).toEqual(['ready', 'ready'])
  })
  expect(askedFor).toEqual([['item-1', 'item-2'], ['item-1']])
})

test('reads every file again for a new source', async () => {
  const askedForPaths: string[] = []
  serveSymbolDiffs(async ({request}) => {
    const body = await request.json()
    askedForPaths.push(body.path)
    return ndjson(body.files.map(modifiedGreet))
  })
  const {rerender} = renderHook(
    ({requests, sourcePath}) => useSymbolDiffs({enabled: true, requests, sourcePath}),
    {initialProps: {requests: REQUESTS, sourcePath: 'o/r/pull/1'}},
  )
  onTestFinished(cleanup)
  await waitFor(() => {
    expect(askedForPaths).toEqual(['o/r/pull/1'])
  })

  rerender({requests: [...REQUESTS], sourcePath: 'o/r/pull/2'})

  await waitFor(() => {
    expect(askedForPaths).toEqual(['o/r/pull/1', 'o/r/pull/2'])
  })
})

test('reads again the files that a re-run left in flight', async () => {
  let release: (() => void) | undefined
  const respond = serveSymbolDiffs(async (info) => {
    if (respond.mock.calls.length === 1) {
      await new Promise<void>((resolve) => {
        release = resolve
      })
    }
    return modifiedGreetPerFile(info)
  })
  const {result, rerender} = mountHook(true)
  await waitFor(() => {
    expect(respond).toHaveBeenCalledTimes(1)
  })

  rerender({requests: [...REQUESTS]})

  await waitFor(() => {
    expect(result.current.entries.map((entry) => entry.status)).toEqual(['ready', 'ready'])
  })
  expect(respond).toHaveBeenCalledTimes(2)
  release?.()
})
