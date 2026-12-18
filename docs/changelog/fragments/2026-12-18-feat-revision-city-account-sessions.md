### feat(revision.city): add account sessions on top of the account store

`src/accounts/lib/account-session.ts` joins the token cipher, the session id and the account store.
`startAccountSession` saves the GitHub user, encrypts the access token for that user and returns a
new session id; the database keeps only its hash. `readAccountSession` returns the user and the
decrypted token for a valid session, and treats an expired GitHub token or a token that no listed
key opens as signed out. `endAccountSession` revokes one session through the new `revokeSession` of
the store. `readAccounts` gives no accounts when the database or a usable key secret is missing.
Nothing calls these functions yet.
