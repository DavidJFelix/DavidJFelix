### fix(revision.city): bind the D1 databases by id only

A secret update on a revision.city worker made the next `cf deploy` and every preview upload stop:
cf compared the config with the remote one and saw the D1 binding's `database_name`, which
Cloudflare does not keep. The `DB` bindings of revision.city and monicandavid.com now give only the
database id, so the configs match and a secret update no longer needs a deploy with `--force`. The
deploy step drops the one-time `--force` of #1444 again.
