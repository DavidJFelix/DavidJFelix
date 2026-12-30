### fix(tooling): move the mise.lock Rust entry with the Rust toolchain pin

A Rust update from Renovate changed only `rust-toolchain.toml`. CI installs mise tools with
`--locked`, so every Rust job then failed because `.config/mise.lock` had no entry for the new
version. A regex manager now reads the Rust entry in `mise.lock` as the same dependency. A group
rule puts both changes in one pull request.
