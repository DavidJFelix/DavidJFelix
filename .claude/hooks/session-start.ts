#!/usr/bin/env bun
import {$} from 'bun'
import {appendFileSync, existsSync, rmSync} from 'node:fs'
import {homedir} from 'node:os'
import {join, resolve} from 'node:path'

// SessionStart hook for Claude Code on the web.
//
// A fresh web container ships with neither the mise toolchain nor any
// node_modules, so it cannot run a single mise task or boot an app. This hook
// bootstraps all of it: the mise-pinned runtimes (node, bun), and the
// repo-root workspace (the linters, formatters, and turbo, plus every app and
// package), so checks (typecheck / lint / format / test / build) and smoke
// boots work the same way they do in CI.
//
// Local sessions only need shell activation persisted for later tool calls.
// Remote web sessions also need the toolchain and app dependencies installed.
const isRemote = process.env.CLAUDE_CODE_REMOTE === 'true'

const home = homedir()
const repo = process.env.CLAUDE_PROJECT_DIR ?? resolve(import.meta.dir, '../..')
const localBin = join(home, '.local', 'bin')
const shims = join(home, '.local', 'share', 'mise', 'shims')
const activationFile = join(repo, '.config', 'mise-agent-env.bash')
const shellQuote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`

// Persist mise activation for every later bash command in the session. Claude
// Code sources CLAUDE_ENV_FILE into the tool shell after that shell has
// started, so BASH_ENV alone never reaches it: a bare `bun` there resolved to
// the container's unpinned bun, which rewrote bun.lock. The `source` line
// activates mise in the tool shell itself; BASH_ENV covers every child bash
// shell it starts. The activation script is idempotent, so sourcing it before
// each command is safe.
const envFile = process.env.CLAUDE_ENV_FILE
if (envFile) {
  const quoted = shellQuote(activationFile)
  appendFileSync(envFile, `export BASH_ENV=${quoted}\nsource ${quoted}\n`)
}

if (!isRemote) {
  process.exit(0)
}

// 1. Install mise itself if the container doesn't already have it.
if (!existsSync(join(localBin, 'mise')) && !Bun.which('mise')) {
  await $`curl -fsSL https://mise.run | sh`
}

// Make mise and its shimmed tools resolvable for the rest of this process, and
// trust the repo config (mise refuses untrusted configs non-interactively).
process.env.PATH = `${localBin}:${shims}:${process.env.PATH}`
process.env.MISE_TRUSTED_CONFIG_PATHS = repo

// 2. Install the toolchain pinned in .config/mise.toml. The committed
//    mise.lock keeps versions deterministic and avoids GitHub release-API
//    lookups, which rate-limit on unauthenticated containers.
await $`mise trust --yes ${join(repo, '.config', 'mise.toml')}`.nothrow().quiet()
await $`mise install`.cwd(repo)

// 3. Purge pre-workspace residue. Containers created before the move to
//    workspaces/web-apps/ (#406) ran this hook's old per-project install
//    loop, which left untracked node_modules and codegen output under
//    repo-root apps/ and packages/; updating the working copy removed the
//    tracked files but not that residue, so every later session tripped the
//    stop hook's untracked-files check on it. The current layout tracks
//    nothing at these paths, so an entirely-untracked directory here can only
//    be residue. Drop this step once no container created before 2026-08-04
//    remains.
await Promise.all(
  ['apps', 'packages'].map(async (legacy) => {
    const legacyDir = join(repo, legacy)
    if (!existsSync(legacyDir)) {
      return
    }
    const tracked = await $`git ls-files -- ${legacy}`.cwd(repo).quiet()
    if (tracked.stdout.toString().trim() !== '') {
      return
    }
    console.log(`==> removing pre-workspace residue: ${legacy}/`)
    rmSync(legacyDir, {recursive: true, force: true})
  }),
)

// 4. Install the repo-root workspace. One bun install covers the root tools
//    (biome, oxlint, oxfmt, prettier, cspell, pi, turbo) and every app and
//    package, which share the root bun.lock. The install is always frozen, so
//    the session gets the same tree as CI and never rewrites a lockfile
//    silently: an unfrozen fallback once re-resolved unrelated packages into a
//    branch's lock. A registry error can be transient, so retry once. If the
//    install still fails, keep going: a broken install must not block the
//    session, and the agent must see lockfile drift and fix it on purpose.
const installEnv = {...process.env, CI: 'true'}
const frozenInstall = () =>
  $`bun install --frozen-lockfile`.cwd(repo).env(installEnv).nothrow().quiet()
console.log('==> bun install: repo root')
let install = await frozenInstall()
if (install.exitCode !== 0) {
  install = await frozenInstall()
}
if (install.exitCode !== 0) {
  console.error('WARN: bun install failed in the repo root')
  console.error(install.stdout.toString())
  console.error(install.stderr.toString())
}

// 5. Install the Playwright chromium browser that djf.io's e2e suite and
//    f311x's visual-regression tests need. The binary is shared across apps via
//    ~/.cache/ms-playwright, so one install covers the repo. Best-effort: a
//    failure here shouldn't abort the session.
const playwrightApp = join(repo, 'workspaces', 'web-apps', 'apps', 'djf.io')
if (existsSync(join(playwrightApp, 'node_modules', '@playwright', 'test'))) {
  console.log('==> playwright install: chromium')
  await $`bun x playwright install --with-deps chromium`
    .cwd(playwrightApp)
    .env(installEnv)
    .nothrow()
    .quiet()
}

console.log('session-start: toolchain + app dependencies ready')
