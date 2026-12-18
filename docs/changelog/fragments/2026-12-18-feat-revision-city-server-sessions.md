### feat(revision.city): keep GitHub sign-in sessions in the account database

Sign-in saves the GitHub user and the encrypted access token in D1 and gives the browser only a
random session id in the `revision-city-session` cookie. Each endpoint reads the token through that
id. The old `diffs-github-auth` cookie, which held the token, is refused and cleared, so each
visitor signs in once more. Sign-out ends the session of that browser only and no longer revokes the
token at GitHub; a "Disconnect GitHub" action will do that later. Sign-in answers 503 without the
new `GITHUB_TOKEN_KEYS` secret or the `DB` binding. Signed-out viewing reads no database.
