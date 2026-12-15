### feat(revision.city): add a page to set your own flags

The new `/flags` page lists each flag with its description, its default in this environment and a
switch. The switch saves a flag override for this browser with `saveFlagOverride` from
`@davidjfelix/flags/browser`, then reloads the page, because the server reads the flags. An override
that matches the default is removed, so the flag follows a later change to its default. The page
asks search engines not to index it, and the smoke test now also loads `/flags`.
