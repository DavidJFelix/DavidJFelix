### chore(tooling): mise installs the Rust toolchain from rust-toolchain.toml

mise now reads the root `rust-toolchain.toml` as a version file, so `mise install` sets up rustup
and the pinned toolchain, with its components and the wasm32 target. Before, nothing in the repo
installed rustup. `rust-toolchain.toml` stays the only Rust pin: `.config/mise.toml` has no `rust`
entry under `[tools]`, because mise sets `RUSTUP_TOOLCHAIN`, and rustup ranks that above the file.
In CI, the Rust and battleground jobs pass `rust: true` to `setup-mise` instead of running
`rustup toolchain install`. Other jobs skip Rust, so they do not download the toolchain.
