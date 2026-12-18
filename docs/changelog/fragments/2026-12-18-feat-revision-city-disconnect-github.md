### feat(revision.city): add Disconnect GitHub next to Sign out

Sign out ends the session of one browser. The new Disconnect GitHub button in the account panel
posts to `/api/auth/github/disconnect`, which revokes the token at GitHub, deletes the GitHub
connection of the user, and ends every session of the user, so no browser stays signed in. A failed
revoke at GitHub is logged, and the disconnect goes on. The account store gains `disconnectUser`.
