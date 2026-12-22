### fix(tooling): force one cf deploy after a secret update

The deploy of revision.city after PR #1361 failed on both workers: `cf deploy` stops a CI upload
when the Worker changed outside a deploy, and a new secret counts as such a change. The only
reported difference was the database name of the D1 binding, which the remote config does not keep.
The deploy runs `cf deploy --prebuilt --force` for this one merge, so the repository's config
replaces the remote one. The next PR removes `--force` again, so the guard is back.
