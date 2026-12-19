### refactor(tooling): run the deployed smoke check on the shared contract

`bin/smoke-url.ts`, the smoke check of previews and of production after a deploy, now calls
`checkRoute` from `@davidjfelix/smoke`, so the local and the deployed checks are the same. A
deployed route now fails when a page names a dev-mode entry, when it names no JS or CSS file, when
any of those files fails or answers with an HTML page, and when the page or a file ends on another
origin. The readiness wait before the smoke check (`bin/await-url-ready.ts`) now fetches through the
package's `fetchSameOrigin`. So it also follows redirects only on the same origin, and it never
sends the Cloudflare Access service token to another host. A redirect to another origin now counts
as not ready. `isAccessLogin` is gone from `bin/cloudflare-access.ts`.
