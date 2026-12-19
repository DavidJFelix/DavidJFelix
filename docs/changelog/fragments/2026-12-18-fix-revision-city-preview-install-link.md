### fix(revision.city): point the install link of a preview at the dev GitHub App

The link to install the GitHub App named the production app on every deploy. A preview signs in
through the dev worker's own GitHub App. So on a preview, the link offered an app that the sign-in
does not use. Each worker now sets `GITHUB_APP_SLUG`, the public name of its own app, in
`cloudflare.config.ts`, and the install link uses it. A worker without a valid name gets the
production app.
