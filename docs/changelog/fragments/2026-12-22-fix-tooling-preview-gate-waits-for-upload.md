### fix(tooling): make the preview checks wait for the new upload

Preview jobs failed at random after the second push to a PR. PR #1395 lost 3 of its 10 previews on
one push and 2 on the next, and the failed apps changed each time.

Each push uploads a new version under the same `pr-<N>` hostname. For a time after the upload,
Cloudflare answers some requests with the previous upload. `bin/await-url-ready.ts` accepted any
status 200, so it let the smoke test and Playwright start too early. They then got a page from one
upload and asked the other for its JS and CSS files. The smoke test saw a 404, and Playwright saw a
page without styles.

`bin/upload-preview.ts` now writes a new id to `preview-upload-id.txt` beside the static assets
before each upload. `bin/await-url-ready.ts` requests that file 50 times in each round, on a new
connection each time, and starts its count again if one answer has a different id. This took up to
130 seconds in PR #1440, so the deadline goes from 3 to 5 minutes. The tests still run against the
`pr-<N>` hostname, because the sign-in of revision.city accepts only that hostname for a preview.

The f311x preview does not have this check. Alchemy deploys it, so it does not use
`bin/upload-preview.ts`.
