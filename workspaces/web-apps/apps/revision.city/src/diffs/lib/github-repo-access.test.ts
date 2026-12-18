import {expect, test, vi} from 'vitest'

import {parseGitHubDiffSource} from './github-diff-source'
import {diagnoseGitHubAccess, resolveGitHubManageAccessURL} from './github-repo-access'

const TOKEN = 'ghu_token'
const PULL_SOURCE = parseGitHubDiffSource('/acme/widgets/pull/7')
// cSpell:ignore revisioncity -- the GitHub App's slug
const INSTALL_URL = 'https://github.com/apps/revisioncity/installations/new'

type FetchLike = (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>

interface GitHubStubOptions {
  installations?: unknown[]
  repoStatus?: number
  userStatus?: number
}

// Stands in for the three endpoints the diagnosis walks: the token check, the
// repository check, and the app's installation list.
const stubGitHub = ({installations = [], repoStatus = 404, userStatus = 200}: GitHubStubOptions) =>
  vi.fn<FetchLike>(async (input) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const url = new URL(href).pathname
    if (url.endsWith('/user')) {
      return new Response(null, {status: userStatus})
    }
    if (url.endsWith('/user/installations')) {
      return Response.json({installations})
    }
    if (url.endsWith('/repos/acme/widgets')) {
      return new Response(null, {status: repoStatus})
    }
    throw new Error(`Unexpected fetch: ${url}`)
  })

const installation = (overrides: Record<string, unknown> = {}) => ({
  id: 42,
  html_url: 'https://github.com/organizations/acme/settings/installations/42',
  account: {login: 'acme'},
  target_type: 'Organization',
  ...overrides,
})

test('leaves non-access failures alone', async () => {
  const fetchImpl = vi.fn<FetchLike>()
  const failure = await diagnoseGitHubAccess({
    fetch: fetchImpl,
    source: PULL_SOURCE,
    status: 500,
    token: TOKEN,
  })

  expect(failure).toBeUndefined()
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('asks a signed-out visitor to sign in without calling GitHub', async () => {
  const fetchImpl = vi.fn<FetchLike>()
  const failure = await diagnoseGitHubAccess({fetch: fetchImpl, source: PULL_SOURCE, status: 404})

  expect(failure?.remedy).toEqual({kind: 'sign-in'})
  expect(failure?.message).toContain('acme/widgets')
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('stays quiet for a signed-out visitor on a non-GitHub source', async () => {
  const failure = await diagnoseGitHubAccess({fetch: vi.fn<FetchLike>(), status: 404})

  expect(failure).toBeUndefined()
})

test('offers a fresh sign-in when GitHub rejects the token', async () => {
  const failure = await diagnoseGitHubAccess({
    fetch: stubGitHub({userStatus: 401}),
    source: PULL_SOURCE,
    status: 404,
    token: TOKEN,
  })

  expect(failure?.remedy).toEqual({kind: 'sign-in-again'})
})

test('points at the installation on the account the visitor owns', async () => {
  const failure = await diagnoseGitHubAccess({
    fetch: stubGitHub({
      installations: [
        installation({
          html_url: 'https://github.com/settings/installations/42',
          target_type: 'User',
        }),
      ],
    }),
    login: 'acme',
    source: PULL_SOURCE,
    status: 404,
    token: TOKEN,
  })

  expect(failure?.remedy).toEqual({
    kind: 'grant-repo-access',
    url: 'https://github.com/settings/installations/42',
  })
  expect(failure?.message).toContain('installed on acme')
  expect(failure?.message).not.toContain('approve')
})

// Only an admin of the account can open an installation's settings page; a
// member or collaborator who can see the installation gets a 404 from GitHub.
test('routes an installation on another account through the install page', async () => {
  const failure = await diagnoseGitHubAccess({
    fetch: stubGitHub({installations: [installation()]}),
    login: 'reviewer',
    source: PULL_SOURCE,
    status: 404,
    token: TOKEN,
  })

  expect(failure?.remedy).toEqual({kind: 'grant-repo-access', url: INSTALL_URL})
  expect(failure?.message).toContain('installed on acme')
  expect(failure?.message).toContain('asks an owner of acme to approve')
})

test('reconstructs the installation settings URL when GitHub omits it', async () => {
  const failure = await diagnoseGitHubAccess({
    fetch: stubGitHub({
      installations: [
        installation({html_url: undefined, target_type: 'User', account: {login: 'Acme'}}),
      ],
    }),
    login: 'acme',
    source: PULL_SOURCE,
    status: 404,
    token: TOKEN,
  })

  expect(failure?.remedy).toEqual({
    kind: 'grant-repo-access',
    url: 'https://github.com/settings/installations/42',
  })
})

test('offers the install page when the owner has no installation of its own', async () => {
  const failure = await diagnoseGitHubAccess({
    fetch: stubGitHub({installations: [installation({account: {login: 'other-org'}})]}),
    login: 'acme',
    source: PULL_SOURCE,
    status: 404,
    token: TOKEN,
  })

  expect(failure?.remedy).toEqual({kind: 'grant-repo-access', url: INSTALL_URL})
  expect(failure?.message).toContain('not installed on acme')
  // The visitor owns the account, so there is nobody else to ask.
  expect(failure?.message).not.toContain('approve')
})

test('offers the install page when the visitor has no installations at all', async () => {
  const failure = await diagnoseGitHubAccess({
    fetch: stubGitHub({}),
    source: PULL_SOURCE,
    status: 404,
    token: TOKEN,
  })

  expect(failure?.remedy).toEqual({kind: 'grant-repo-access', url: INSTALL_URL})
})

test('separates a readable repository from an unreadable pull request', async () => {
  const failure = await diagnoseGitHubAccess({
    fetch: stubGitHub({repoStatus: 200}),
    source: PULL_SOURCE,
    status: 404,
    token: TOKEN,
  })

  expect(failure?.remedy).toBeUndefined()
  expect(failure?.message).toContain('pull request #7')
})

test('manages access at the installation on the account the visitor owns when it is the only one', async () => {
  const url = await resolveGitHubManageAccessURL({
    fetch: stubGitHub({
      installations: [
        installation({
          html_url: 'https://github.com/settings/installations/42',
          target_type: 'User',
        }),
      ],
    }),
    login: 'Acme',
    token: TOKEN,
  })

  expect(url).toBe('https://github.com/settings/installations/42')
})

// A collaborator on someone else's repository sees that installation without
// being able to open its settings page, which 404s for anyone but the owner.
test('sends a visitor whose only installation is on another account to the install page', async () => {
  const url = await resolveGitHubManageAccessURL({
    fetch: stubGitHub({installations: [installation()]}),
    login: 'reviewer',
    token: TOKEN,
  })

  expect(url).toBe(INSTALL_URL)
})

test('lets GitHub ask which account when there are several installations', async () => {
  const url = await resolveGitHubManageAccessURL({
    fetch: stubGitHub({
      installations: [installation(), installation({id: 43, account: {login: 'other-org'}})],
    }),
    login: 'acme',
    token: TOKEN,
  })

  expect(url).toBe(INSTALL_URL)
})

test('sends a visitor with no installation to the install page', async () => {
  const url = await resolveGitHubManageAccessURL({
    fetch: stubGitHub({}),
    login: 'acme',
    token: TOKEN,
  })

  expect(url).toBe(INSTALL_URL)
})

test('reports an SSO or rate-limit block on the repository as its own case', async () => {
  const failure = await diagnoseGitHubAccess({
    fetch: stubGitHub({repoStatus: 403}),
    source: PULL_SOURCE,
    status: 404,
    token: TOKEN,
  })

  expect(failure?.remedy).toBeUndefined()
  expect(failure?.message).toContain('blocked access to acme/widgets')
})

// Previews are versions of the dev worker, which signs in through its own app.
test('offers the install page of the app that the worker names', async () => {
  vi.stubEnv('GITHUB_APP_SLUG', 'revision-city-dev')

  const url = await resolveGitHubManageAccessURL({
    fetch: stubGitHub({}),
    login: 'acme',
    token: TOKEN,
  })
  const failure = await diagnoseGitHubAccess({
    fetch: stubGitHub({}),
    source: PULL_SOURCE,
    status: 404,
    token: TOKEN,
  })

  const devInstallURL = 'https://github.com/apps/revision-city-dev/installations/new'
  expect(url).toBe(devInstallURL)
  expect(failure?.remedy).toEqual({kind: 'grant-repo-access', url: devInstallURL})
})

test.each(['', 'Revision City', '../settings', 'revisioncity/installations'])(
  'falls back to the production app when the worker names %j',
  async (slug) => {
    vi.stubEnv('GITHUB_APP_SLUG', slug)

    const url = await resolveGitHubManageAccessURL({
      fetch: stubGitHub({}),
      login: 'acme',
      token: TOKEN,
    })

    expect(url).toBe(INSTALL_URL)
  },
)
