import {expect, test} from 'bun:test'
import {buildCommentBody, upsertStickyComment} from './comment-preview'
import type {GhClient, GhResponse} from './github-api'

const base = {
  marker: '<!-- preview-app -->',
  title: 'app preview',
  footer: 'Preview version `pr-7`; replaced on each push, inert once this PR closes.',
  url: 'https://pr-7-app.acct.workers.dev/',
}

test('a failing smoke test keeps the deployed-app link and names the failing stage', () => {
  const body = buildCommentBody({
    ...base,
    deployOutcome: 'success',
    smokeOutcome: 'failure',
    e2eOutcome: 'skipped',
  })

  expect(body).toContain('- Preview: https://pr-7-app.acct.workers.dev/')
  expect(body).toContain('- Smoke: ❌ failed')
  expect(body).toContain('- Screenshots: _skipped_')
  expect(body).not.toContain('deploy failed')
})

test('a failing screenshot suite keeps the link and shows smoke passed', () => {
  const body = buildCommentBody({
    ...base,
    deployOutcome: 'success',
    smokeOutcome: 'success',
    e2eOutcome: 'failure',
  })

  expect(body).toContain('- Preview: https://pr-7-app.acct.workers.dev/')
  expect(body).toContain('- Smoke: ✅ passed')
  expect(body).toContain('- Screenshots: ❌ failed')
})

test('all stages passing renders the link and two passed lines', () => {
  const body = buildCommentBody({
    ...base,
    deployOutcome: 'success',
    smokeOutcome: 'success',
    e2eOutcome: 'success',
  })

  expect(body).toContain('- Preview: https://pr-7-app.acct.workers.dev/')
  expect(body).toContain('- Smoke: ✅ passed')
  expect(body).toContain('- Screenshots: ✅ passed')
})

test('a failed deploy explains itself instead of linking, and downstream stages read skipped', () => {
  const body = buildCommentBody({
    ...base,
    url: undefined,
    deployOutcome: 'failure',
    smokeOutcome: 'skipped',
    e2eOutcome: 'skipped',
  })

  expect(body).toContain('- Preview: _deploy failed — see the workflow logs_')
  expect(body).not.toContain('workers.dev')
  expect(body).toContain('- Smoke: _skipped_')
  expect(body).toContain('- Screenshots: _skipped_')
})

test('a deploy that never ran (empty outcome) also reads as deploy failed', () => {
  const body = buildCommentBody({
    ...base,
    url: undefined,
    deployOutcome: undefined,
    smokeOutcome: undefined,
    e2eOutcome: undefined,
  })

  expect(body).toContain('- Preview: _deploy failed — see the workflow logs_')
})

test('a successful deploy with no captured URL says so rather than claiming deploy failed', () => {
  const body = buildCommentBody({
    ...base,
    url: undefined,
    deployOutcome: 'success',
    smokeOutcome: 'failure',
    e2eOutcome: 'skipped',
  })

  expect(body).toContain(
    '- Preview: _deployed, but no preview URL was captured — see the workflow logs_',
  )
  expect(body).not.toContain('deploy failed')
})

test('the body opens with the sticky marker and heading the upsert scans for', () => {
  const body = buildCommentBody({
    ...base,
    deployOutcome: 'success',
    smokeOutcome: 'success',
    e2eOutcome: 'success',
  })

  expect(body.startsWith('<!-- preview-app -->\n### app preview\n\n')).toBe(true)
  expect(body.endsWith(`_${base.footer}_`)).toBe(true)
})

interface FakeComment {
  readonly id: number
  readonly body: string
  readonly user: {readonly type: string}
}

interface GhCall {
  readonly method: string
  readonly path: string
  readonly payload?: unknown
}

interface FakeGhParams {
  readonly comments: readonly FakeComment[]
  readonly answer?: (call: GhCall) => GhResponse
}

// A GitHub client that serves `comments` 100 per page and records every call.
function fakeGh({comments, answer}: FakeGhParams): {gh: GhClient; calls: GhCall[]} {
  const calls: GhCall[] = []
  const gh: GhClient = async (method, path, payload) => {
    calls.push({method, path, payload})
    if (method === 'GET') {
      const page = Number(new URLSearchParams(path.split('?')[1]).get('page'))
      return {status: 200, body: comments.slice((page - 1) * 100, page * 100)}
    }
    return answer?.({method, path, payload}) ?? {status: method === 'DELETE' ? 204 : 200, body: {}}
  }
  return {gh, calls}
}

const repo = 'owner/repo'
const bot = {type: 'Bot'}
const person = {type: 'User'}
const writes = (calls: readonly GhCall[]) => calls.filter((call) => call.method !== 'GET')

test('the upsert edits only the bot marker comment and leaves comments by people alone', async () => {
  const {gh, calls} = fakeGh({
    comments: [
      {id: 1, body: `${base.marker}\nolder`, user: person},
      {id: 2, body: `${base.marker}\nlast run`, user: bot},
      {id: 3, body: `> ${base.marker}\nquoted`, user: person},
    ],
  })

  await upsertStickyComment({gh, repo, prNumber: '7', marker: base.marker, body: 'new body'})

  expect(writes(calls)).toEqual([
    {method: 'PATCH', path: `/repos/${repo}/issues/comments/2`, payload: {body: 'new body'}},
  ])
})

test('the upsert finds the sticky comment past the first 100 comments', async () => {
  const chatter = Array.from({length: 150}, (_, i) => ({
    id: i + 1,
    body: `comment ${i}`,
    user: person,
  }))
  const {gh, calls} = fakeGh({
    comments: [...chatter, {id: 151, body: `${base.marker}\nlast run`, user: bot}],
  })

  await upsertStickyComment({gh, repo, prNumber: '7', marker: base.marker, body: 'new body'})

  expect(calls.filter((call) => call.method === 'GET')).toHaveLength(2)
  expect(writes(calls)).toEqual([
    {method: 'PATCH', path: `/repos/${repo}/issues/comments/151`, payload: {body: 'new body'}},
  ])
})

test('the upsert deletes later duplicates and keeps other bots comments', async () => {
  const {gh, calls} = fakeGh({
    comments: [
      {id: 1, body: 'See this change in revision.city:', user: bot},
      {id: 2, body: `${base.marker}\nfirst run`, user: bot},
      {id: 3, body: '<!-- preview-other-app -->\nanother app', user: bot},
      {id: 4, body: `${base.marker}\nsecond run`, user: bot},
    ],
  })

  await upsertStickyComment({gh, repo, prNumber: '7', marker: base.marker, body: 'new body'})

  expect(writes(calls)).toEqual([
    {method: 'DELETE', path: `/repos/${repo}/issues/comments/4`, payload: undefined},
    {method: 'PATCH', path: `/repos/${repo}/issues/comments/2`, payload: {body: 'new body'}},
  ])
})

test('the upsert posts a new comment when no bot comment has the marker', async () => {
  const {gh, calls} = fakeGh({comments: [{id: 1, body: base.marker, user: person}]})

  await upsertStickyComment({gh, repo, prNumber: '7', marker: base.marker, body: 'new body'})

  expect(writes(calls)).toEqual([
    {method: 'POST', path: `/repos/${repo}/issues/7/comments`, payload: {body: 'new body'}},
  ])
})

test('a duplicate that is already gone does not stop the edit', async () => {
  const {gh, calls} = fakeGh({
    comments: [
      {id: 2, body: `${base.marker}\nfirst run`, user: bot},
      {id: 4, body: `${base.marker}\nsecond run`, user: bot},
    ],
    answer: ({method}) =>
      method === 'DELETE' ? {status: 404, body: 'Not Found'} : {status: 200, body: {}},
  })

  await upsertStickyComment({gh, repo, prNumber: '7', marker: base.marker, body: 'new body'})

  expect(writes(calls).map(({method}) => method)).toEqual(['DELETE', 'PATCH'])
})

test('a failed edit is an error with the GitHub answer', async () => {
  const {gh} = fakeGh({
    comments: [{id: 2, body: `${base.marker}\nlast run`, user: bot}],
    answer: () => ({status: 403, body: 'Resource not accessible by integration'}),
  })

  await expect(
    upsertStickyComment({gh, repo, prNumber: '7', marker: base.marker, body: 'new body'}),
  ).rejects.toThrow('PATCH /repos/owner/repo/issues/comments/2 -> HTTP 403 Resource not accessible')
})
