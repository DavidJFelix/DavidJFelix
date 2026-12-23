import {bindings, defineConfig, exports} from 'cf/config'

// Settings both workers share. Each mode below returns a complete worker:
// nothing is inherited between them.
const shared = {
  // The custom entry wraps the TanStack Start handler with `withSentry` from
  // @sentry/cloudflare. Server-side Sentry reads VITE_PUBLIC_SENTRY_DSN, which
  // the build inlines, and does nothing until the DSN is set.
  entrypoint: './src/server.ts',
  compatibilityDate: '2026-12-01',
  compatibilityFlags: ['nodejs_compat'],
  // Cloudflare lets a Workflow instance make 10,000 subrequests by default.
  // Each fetch and each D1 query counts, and after the limit each call fails. A
  // review run at its size limits needs more. The worst case of one run:
  // - `MAX_REVIEWED_CHUNKS` (150) x 3 reviewers gives 450 chunk reviews.
  // - A chunk review runs 1 review loop and `MAX_VERIFIED_FINDINGS` (5) check
  //   loops.
  // - A loop makes at most 6 model calls and `MAX_TOOL_ROUNDS` (4) x
  //   `MAX_TOOL_CALLS_PER_ROUND` (6) = 24 tool runs. A tool run reads at most 1
  //   blob.
  // - The OpenRouter client sends a model call at most 3 times
  //   (`DEFAULT_RETRY_DELAYS_MS`).
  // - So one chunk review makes 6 x 6 x 3 = 108 OpenRouter requests, 6 x 24 =
  //   144 blob reads and 2 D1 queries: 254 subrequests.
  // 450 x 254 = 114,300, plus about 1,000 for the rest of the run. The
  // remainder, about 34,700, lets about 45 review steps (3 chunk reviews each)
  // run again. With REVIEW_ENGINE "shadow", the harness then reviews the same
  // chunks. A harness ask makes 1 Durable Object call and at most 10 blob
  // reads, so the shadow adds at most 450 x (6 x 11 + 2) = 30,600, plus one
  // edit of the summary comment. The shadow runs after the posted review, so
  // at the limit only the calls of the shadow fail. The limit applies to the
  // whole Worker, and the dev worker has it too, so the viewer routes get the
  // same limit.
  limits: {subrequests: 150_000},
  // Logs and traces go to Honeycomb through the observability destinations
  // that the account sets in the dashboard.
  observability: {
    logs: {enabled: true, destinations: ['honeycomb-logs']},
    traces: {enabled: true, destinations: ['honeycomb-traces']},
  },
}

// Bindings both workers share.
const sharedEnv = {
  // The deployed version's id, for the share card routes.
  CF_VERSION_METADATA: bindings.versionMetadata(),
}

// GitHub App sign-in (src/diffs/lib/github-auth.ts, served under
// /api/auth/github) reads three secrets from the worker env:
// GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET, and GITHUB_TOKEN_KEYS.
// GITHUB_TOKEN_KEYS holds the keys that encrypt the GitHub tokens in the `DB`
// database (src/accounts/lib/token-cipher.ts). Set them with `cf workers
// secrets update`. Without the two client secrets a signed-out diff has no API
// fallback when the public github.com route fails. Without any of the three or
// the `DB` binding, login and callback answer 503 and no one can sign in.
// Each mode sets GITHUB_APP_SLUG, the public name of its own app, for the
// install link (src/diffs/lib/github-repo-access.ts).
//
// The worker gets a local value from .dev.vars (see .dev.vars.example) only for
// a declared secret, and a deploy fails if a declared secret is not set. A
// deploy does not need these secrets, so the config declares them only in the
// `development` mode, which `vite dev` uses.
const localSecrets = {
  GITHUB_APP_CLIENT_ID: bindings.secret(),
  GITHUB_APP_CLIENT_SECRET: bindings.secret(),
  GITHUB_TOKEN_KEYS: bindings.secret(),
  GITHUB_APP_PRIVATE_KEY: bindings.secret(),
  GITHUB_WEBHOOK_SECRET: bindings.secret(),
  OPENROUTER_API_KEY: bindings.secret(),
  REVIEW_MODEL: bindings.secret(),
}

export default defineConfig(({mode}) => {
  // The dev worker, which a build with `--mode dev` selects: a second
  // deployment of this same app on a stable workers.dev host, used as the OAuth
  // redirect target for per-PR previews. Previews cannot be registered as
  // callback URLs (GitHub allows no wildcards), so they proxy sign-in through
  // this one, which does have a registered callback on its own GitHub App. It
  // carries its own GITHUB_APP_CLIENT_ID / GITHUB_APP_CLIENT_SECRET (the dev
  // GitHub App's). It has no reviews: the webhook answers 503 there.
  if (mode === 'dev') {
    return {
      worker: {
        ...shared,
        // Previews upload as versions of this worker, and the sign-in proxy
        // addresses it by name.
        name: 'revision-city-dev',
        // The stable workers.dev host is the registered OAuth callback
        // origin, and the pr-<N> preview aliases need preview URLs.
        workersDev: true,
        previewUrls: true,
        env: {
          ...sharedEnv,
          // The dev GitHub App, which every preview signs in through.
          GITHUB_APP_SLUG: bindings.text('dev-revision-city'),
          // The dev worker has no `REVIEW_AGENT` binding, so it keeps
          // "tool-loop": a review with "harness" and no binding fails.
          REVIEW_ENGINE: bindings.text('tool-loop'),
          // Where a per-PR preview (an uploaded version of this same worker)
          // proxies sign-in. Previews share this worker's GitHub App secrets,
          // so only the authorization code ever crosses origins. Only this
          // stable host runs sign-in for previews, and only for pr-<N> previews
          // of this worker on this subdomain. Production has no value here, so
          // it never proxies or runs sign-in for previews.
          PREVIEW_AUTH_PROXY_URL: bindings.text('https://revision-city-dev.nullserve.workers.dev'),
          // A database apart from production's. Main's deploy applies the
          // drizzle/ migrations to it (`devD1DatabaseId` in
          // bin/plan-affected-apps.ts). The previews share it and apply no
          // migrations of their own. The binding names the database by id
          // only (D1 database `revision-city-dev`): see `DB` below.
          DB: bindings.d1({id: '049aa621-3f9d-4f84-84b5-a36140cac59d'}),
          // Probe only: sends a request out through Cloudflare Gateway.
          EGRESS: bindings.vpcNetwork({networkId: 'cf1:network'}),
        },
      },
    }
  }
  return {
    worker: {
      ...shared,
      name: 'revision-city',
      domains: ['revision.city', 'www.revision.city'],
      // Version URLs stay off for production. Previews upload as versions of
      // the dev worker, so no production version needs a public workers.dev
      // host.
      previewUrls: false,
      // Pull request reviews (src/reviews). GitHub sends the app's webhooks to
      // /api/github/webhook, which starts one ReviewWorkflow instance for each
      // review, and one CheckRunWorkflow instance for each thread sync or
      // dismissal. D1 keeps each chunk review and one row for each review run. A
      // saved chunk review stays valid while the chunk and the files that its
      // reviewer read do not change. The one-time setup in #790 created the
      // database. The production deploy applies pending drizzle/ migrations
      // before `cf deploy` (cd-deploy-web-apps.yml). The reviews read five
      // secrets: GITHUB_APP_CLIENT_ID (above), GITHUB_APP_PRIVATE_KEY,
      // GITHUB_WEBHOOK_SECRET, OPENROUTER_API_KEY, and REVIEW_MODEL (an
      // OpenRouter model slug that supports tool calls).
      exports: {
        ReviewWorkflow: exports.workflow({name: 'revision-city-review'}),
        // One instance runs at a time, so that two writes to a check run cannot
        // happen in the wrong order. GitHub has no conditional write of a check
        // run. An instance that waits to retry a step frees its place.
        CheckRunWorkflow: exports.workflow({
          name: 'revision-city-check-run',
          concurrency: {limit: 1},
        }),
      },
      env: {
        ...sharedEnv,
        // cSpell:ignore revisioncity -- the production GitHub App's slug
        GITHUB_APP_SLUG: bindings.text('revisioncity'),
        // Which engine asks the model for a review: "tool-loop"
        // (src/reviews/lib/tool-loop.ts), "harness" (the `ReviewAgent` below),
        // or "shadow": the tool loop reviews and posts, and then the harness
        // reviews the same chunks. The shadow logs its result and adds one line
        // to the summary comment (src/reviews/lib/shadow-review.ts).
        REVIEW_ENGINE: bindings.text('shadow'),
        REVIEW_WORKFLOW: bindings.workflow({
          name: 'revision-city-review',
          worker: 'revision-city',
          exportName: 'ReviewWorkflow',
        }),
        CHECK_RUN_WORKFLOW: bindings.workflow({
          name: 'revision-city-check-run',
          worker: 'revision-city',
          exportName: 'CheckRunWorkflow',
        }),
        // The harness Worker `revision-city-harness-opencode`
        // (workspaces/harnesses/opencode) has the `ReviewAgent` Durable
        // Object. With REVIEW_ENGINE "tool-loop", each review run sends it one
        // probe prompt (src/reviews/lib/review-agent-probe.ts). With
        // "harness", each chunk review and each check of a finding asks it.
        // With "shadow", the shadow review asks it. A deploy of this Worker
        // fails when that Worker or its class does not exist.
        REVIEW_AGENT: bindings.durableObject({
          worker: 'revision-city-harness-opencode',
          exportName: 'ReviewAgent',
        }),
        // D1 database `revision-city`, by id only. Cloudflare does not keep a
        // binding's database name, so with a name cf sees a difference after
        // each secret update and stops the deploy.
        DB: bindings.d1({id: 'e62e3ce1-5045-4b3f-a557-b05a13b0095f'}),
        ...(mode === 'development' ? localSecrets : {}),
      },
    },
  }
})
