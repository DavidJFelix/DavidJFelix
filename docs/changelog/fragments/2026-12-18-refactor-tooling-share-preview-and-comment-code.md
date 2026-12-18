### refactor(tooling): share the preview address and the GitHub client of the comment scripts

`bin/upload-preview.ts` built the `pr-<N>` preview address with its own copy of the template in
`bin/preview-url.ts`. It now calls `previewUrl` with the subdomain from the CLI output. So the build
and the checks after the upload get the address from one function.

`bin/comment-preview.ts` and `bin/comment-revision-city-links.ts` each had a GitHub client and a
loop over the pages of a list. Both now use `bin/github-api.ts`: one client, one page walk, and one
error message format. Each script keeps its own rules. The preview comment still edits only a bot
comment that starts with its marker, and it deletes later duplicates. A 404 on a duplicate still
means that the duplicate is already gone. The links comment still posts a new comment when the PR
opens and on each push.

New tests cover these cases:

- preview alias addresses, and CLI output with no usable address
- a sticky comment after the first 100 comments
- other bot comments and comments by people, which the upsert keeps
- the client and the page walk on their own
