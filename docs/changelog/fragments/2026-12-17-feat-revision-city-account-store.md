### feat(revision.city): add account tables and store

The migration `0003_accounts` adds three D1 tables for the move to accounts on the server. `users`
holds a random id, the GitHub user id, the login and the avatar. `sessions` holds the SHA-256 hash
of the session id, the user, the host, the expiry time and the revoke time. `github_connections`
holds the encrypted GitHub tokens of each user, their expiry times and the key version.

The new `src/accounts/lib/account-store.ts` saves a sign-in in two calls, because the token cipher
needs the user id before it encrypts. `saveUser` adds the user, or updates the login and the avatar
of the user with the same GitHub user id. It is one statement, so two first sign-ins at the same
time make one user. `saveSignIn` replaces the connection of the user and adds the session.
`readSession` reads the user and the connection in one query, only for a session that is not
revoked, not expired and of the request host. Nothing calls the store yet.

The store has a SQLite and an in-memory implementation, and it handles only ciphertext and hashes.
The store tests and the review run store tests now share one helper that runs the migrations on
`node:sqlite`.
