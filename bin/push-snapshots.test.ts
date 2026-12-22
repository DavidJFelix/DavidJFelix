import {expect, test} from 'bun:test'
import {commitMessage, isBaselinePath, reportBody} from './push-snapshots'

const apps = 'workspaces/web-apps/apps'

test.each([
  ['a baseline of a planned app', `${apps}/djf.io/src/seo.e2e.test.ts-snapshots/og.png`, true],
  ['a new baseline in a nested folder', `${apps}/djf.io/src/pages/x-snapshots/new.png`, true],
  ['a baseline of an app the plan left out', `${apps}/ravrun/src/x-snapshots/a.png`, false],
  ['an app whose name starts with a planned name', `${apps}/djf.io2/src/x-snapshots/a.png`, false],
  ['a source file of a planned app', `${apps}/djf.io/src/pages/index.astro`, false],
  ['a file below a baseline folder', `${apps}/djf.io/src/x-snapshots/sub/a.png`, false],
  ['a workflow', '.depot/workflows/bot-update-snapshots.yml', false],
])('accepts only baseline files of planned apps: %s', (_name, path, accepted) => {
  expect(isBaselinePath({path, dirs: ['djf.io']})).toBe(accepted)
})

test('names one app as the commit scope, several apps in the subject', () => {
  expect(commitMessage({updated: ['djf.io']})).toBe(
    'test(djf.io): update Playwright visual baselines',
  )
  expect(commitMessage({updated: ['djf.io', 'pkg.dog', 'ravrun']})).toBe(
    'test(web-apps): update Playwright visual baselines of djf.io, pkg.dog, and ravrun',
  )
})

test('reports each outcome of a refresh on its own line', () => {
  const body = reportBody({
    updated: ['djf.io'],
    unchanged: ['pkg.dog', 'ravrun'],
    failed: ['onvibes.org'],
    pushedCommit: 'abc1234',
    jobUrl: 'https://depot.dev/orgs/o/workflows/w?job=j',
  })

  expect(body.split('\n\n')).toEqual([
    'Updated the Playwright baselines of djf.io in abc1234. The push starts the checks of this PR again.',
    'The baselines of pkg.dog and ravrun already match.',
    'The refresh of onvibes.org failed, so its baselines did not change. Run: https://depot.dev/orgs/o/workflows/w?job=j',
  ])
})

test('says so when the PR touches no app with baselines', () => {
  expect(
    reportBody({
      updated: [],
      unchanged: [],
      failed: [],
      pushedCommit: undefined,
      jobUrl: undefined,
    }),
  ).toBe('This PR touches no app with Playwright baselines, so the bot changed nothing.')
})
