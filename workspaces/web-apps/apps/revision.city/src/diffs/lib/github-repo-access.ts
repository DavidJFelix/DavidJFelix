import {createGitHubApiUrl, createGitHubHeaders, type GitHubFetch} from '@/lib/github-http'

import type {GitHubAccessRemedy} from './github-access-remedy'
import {type AppInstallation, readAppInstallations} from './github-app-installations'
import {encodeURLSegment, type GitHubDiffSource, type GitHubRepo} from './github-diff-source'
import {isNullish} from './nullish'

// cSpell:ignore revisioncity -- the production GitHub App's slug
const PRODUCTION_GITHUB_APP_SLUG = 'revisioncity'
const GITHUB_APP_SLUG_PATTERN = /^[a-z0-9-]+$/u
// GitHub answers 404 rather than 403 for repositories a token cannot see, so
// all three statuses mean "look closer" rather than "the diff is missing".
const ACCESS_FAILURE_STATUSES = new Set([401, 403, 404])
const SIGN_IN_AGAIN_FAILURE: GitHubAccessFailure = {
  message: 'GitHub rejected the sign-in as expired or revoked.',
  remedy: {kind: 'sign-in-again'},
}

export interface GitHubAccessFailure {
  message: string
  remedy?: GitHubAccessRemedy
}

export interface DiagnoseGitHubAccessParams {
  fetch?: GitHubFetch
  // The signed-in login, used only to tell the visitor's own account apart from
  // someone else's, where granting access may be another person's call.
  login?: string
  source?: GitHubDiffSource
  status: number
  token?: string
}

// Turns an opaque GitHub failure into something the visitor can act on. GitHub
// hides repositories a token cannot see behind a plain 404, so the only way to
// tell "not signed in" from "app not installed" from "repository not granted"
// is to ask GitHub about the token, the repository, and the app's installations
// in turn. Returns undefined when the status is not access-shaped or nothing
// useful can be said, leaving the caller's own message in place.
export async function diagnoseGitHubAccess(
  params: DiagnoseGitHubAccessParams,
): Promise<GitHubAccessFailure | undefined> {
  if (!ACCESS_FAILURE_STATUSES.has(params.status)) {
    return undefined
  }

  const {source, token} = params
  if (isNullish(token)) {
    return isNullish(source)
      ? undefined
      : {
          message: `The revision.city GitHub App cannot see ${formatRepo(source.repo)}. If it is private, sign in with GitHub and grant the app access to it.`,
          remedy: {kind: 'sign-in'},
        }
  }

  return describeSignedInFailure({...params, token})
}

async function describeSignedInFailure({
  fetch: fetcher = fetch,
  login,
  source,
  token,
}: DiagnoseGitHubAccessParams & {token: string}): Promise<GitHubAccessFailure | undefined> {
  const tokenStatus = await fetchGitHubStatus('/user', token, fetcher)
  if (tokenStatus === 401) {
    return SIGN_IN_AGAIN_FAILURE
  }
  if (tokenStatus === 403) {
    return {
      message:
        'GitHub accepted the sign-in but blocked it. Check SSO authorization or rate limits.',
    }
  }
  if (tokenStatus !== 200) {
    return {message: 'GitHub could not confirm the sign-in.', remedy: {kind: 'sign-in-again'}}
  }

  if (isNullish(source)) {
    return {message: 'GitHub accepted the sign-in, but the patch endpoint was not accessible.'}
  }

  const repoName = formatRepo(source.repo)
  const repoStatus = await fetchGitHubStatus(
    `/repos/${encodeURLSegment(source.repo.owner)}/${encodeURLSegment(source.repo.repo)}`,
    token,
    fetcher,
  )
  if (repoStatus === 401) {
    return SIGN_IN_AGAIN_FAILURE
  }
  if (repoStatus === 403) {
    return {
      message: `GitHub accepted the sign-in but blocked access to ${repoName}. Check SSO authorization or rate limits.`,
    }
  }
  if (repoStatus === 404) {
    return describeMissingRepoAccess({login, repo: source.repo, token, fetcher})
  }
  if (source.kind === 'pull') {
    return {
      message: `${repoName} is readable, but pull request #${source.number} is not. Check that the pull request exists.`,
    }
  }
  return {message: `${repoName} is readable, but the requested diff is not.`}
}

interface DescribeMissingRepoAccessParams {
  fetcher: GitHubFetch
  login?: string
  repo: GitHubRepo
  token: string
}

// The signed-in token works and the repository is invisible to it. Either the
// app is not installed on the owner at all, or it is installed with a
// repository selection this one is not part of -- different destinations on
// GitHub, so the installation list decides which.
async function describeMissingRepoAccess({
  fetcher,
  login,
  repo,
  token,
}: DescribeMissingRepoAccessParams): Promise<GitHubAccessFailure> {
  const repoName = formatRepo(repo)
  const installations = await readAppInstallations({fetcher, token})
  const ownerInstallation = findInstallationForOwner(installations, repo.owner)
  const grantURL =
    !isNullish(ownerInstallation) &&
    !isNullish(login) &&
    canConfigureInstallation(ownerInstallation, login)
      ? ownerInstallation.settingsURL
      : readGitHubAppInstallURL()
  // Granting access to someone else's account or organization may be a
  // permission the visitor does not hold; GitHub turns the same flow into a
  // request to an owner, which is worth saying before they click.
  const approvalNote =
    isNullish(login) || login.toLowerCase() === repo.owner.toLowerCase()
      ? ''
      : ` If you cannot grant it yourself, GitHub asks an owner of ${repo.owner} to approve.`
  const message = isNullish(ownerInstallation)
    ? `The revision.city GitHub App is not installed on ${repo.owner}, so it cannot see ${repoName}. Install it and grant access to the repository.${approvalNote}`
    : `The revision.city GitHub App is installed on ${repo.owner} but was not granted access to ${repoName}. Add the repository to the installation, or check the URL if the name is wrong.${approvalNote}`

  return {message, remedy: {kind: 'grant-repo-access', url: grantURL}}
}

export interface ResolveGitHubManageAccessURLParams {
  fetch?: GitHubFetch
  // The signed-in login, which decides whether an installation's own settings
  // page is one the visitor can open.
  login: string
  token: string
}

// Where a signed-in visitor goes to change which repositories the app may read,
// with no particular repository in mind. One installation on their own account
// has one obvious page; anything else means letting GitHub ask which account
// they meant.
export async function resolveGitHubManageAccessURL({
  fetch: fetcher = fetch,
  login,
  token,
}: ResolveGitHubManageAccessURLParams): Promise<string> {
  const installations = await readAppInstallations({fetcher, token})
  const soleInstallation = installations.length === 1 ? installations[0] : undefined
  return !isNullish(soleInstallation) && canConfigureInstallation(soleInstallation, login)
    ? soleInstallation.settingsURL
    : readGitHubAppInstallURL()
}

// Production and the dev worker, whose versions are the previews, sign in
// through different GitHub Apps.
function readGitHubAppInstallURL(): string {
  const slug = process.env.GITHUB_APP_SLUG
  const appSlug =
    !isNullish(slug) && GITHUB_APP_SLUG_PATTERN.test(slug) ? slug : PRODUCTION_GITHUB_APP_SLUG
  return `https://github.com/apps/${appSlug}/installations/new`
}

// The installation list covers every installation the visitor can reach through
// a repository, but an installation's settings page opens only for an admin of
// the account it is on: a collaborator on someone else's repository, or a plain
// member of an organization, gets a 404 there. The visitor is an admin of their
// own account and nothing else is knowable, so everyone else goes through the
// install page, where GitHub picks the account and handles who may configure it.
function canConfigureInstallation(installation: AppInstallation, login: string): boolean {
  return installation.accountLogin.toLowerCase() === login.toLowerCase()
}

function findInstallationForOwner(
  installations: readonly AppInstallation[],
  owner: string,
): AppInstallation | undefined {
  return installations.find(
    (installation) => installation.accountLogin.toLowerCase() === owner.toLowerCase(),
  )
}

async function fetchGitHubStatus(
  path: string,
  token: string,
  fetcher: GitHubFetch,
): Promise<number> {
  try {
    const response = await fetchGitHub(path, token, fetcher)
    return response.status
  } catch {
    return 0
  }
}

function fetchGitHub(path: string, token: string, fetcher: GitHubFetch): Promise<Response> {
  return fetcher(createGitHubApiUrl({path}), {
    cache: 'no-store',
    headers: createGitHubHeaders({media: 'json', authorization: {kind: 'token', token}}),
  })
}

function formatRepo(repo: GitHubRepo): string {
  return `${repo.owner}/${repo.repo}`
}
