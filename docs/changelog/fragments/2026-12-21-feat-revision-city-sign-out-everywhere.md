### feat(revision.city): add a settings page with Sign out everywhere

The new `/settings` page shows the GitHub login of the account and a Sign out everywhere button,
which posts to `/api/auth/github/logout-everywhere` and ends every session of the user, so no
browser stays signed in. The GitHub connection stays; the next sign-in replaces it. Sign out in the
account panel still ends the session of this browser only, and the panel links to the new page. The
account store gains `revokeUserSessions`.
