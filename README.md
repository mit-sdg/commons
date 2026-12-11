# Commons

Commons' forum runs on the Rust sync engine. It serves discussions, feeds,
moderation, notifications, and the accounts and sessions they use. The rest
of Commons will follow. The build reads the specifications under [app/](app/),
and the Rust server stores forum state in a local file journal.

## Build and test

From the repository root on Unix, use Rust 1.100 as selected by
`rust-toolchain.toml`.

```sh
cargo build --locked
cargo test --locked
cargo test --locked -- --ignored
```

The default suite checks Commons' concepts, compositions, HTTP API, drivers,
and stored schema. The ignored fixture tests also compare answers across HTTP,
journal restarts, and background snapshots. Of the 411 steps originally
recorded in Commons, 410 match after normalization. The replay expects two
reactions in the remaining step, `reactionsByUserMara`.

## Serve

Create a journal and start the server.

```sh
FORUM_DATA_DIR=./forum-data FORUM_CREATE_STORE=1 cargo run --locked --bin serve
```

Check readiness and read the forum identity from another terminal.

```sh
curl --fail http://127.0.0.1:8080/health/ready
curl --fail --json '{}' http://127.0.0.1:8080/api/forum
```

For subsequent starts, set `FORUM_DATA_DIR` to the same directory and omit
`FORUM_CREATE_STORE`. To try the API with temporary state, set
`FORUM_IN_MEMORY=1` and leave `FORUM_DATA_DIR` unset. The server binds to
`127.0.0.1:8080` by default. Set `FORUM_BIND` to change the listener and
`FORUM_PUBLIC_ORIGIN` to set the browser-facing origin.

To enable initial administrator setup, set `FORUM_SETUP_VERIFIER` to the
setup secret's scrypt PHC verifier before starting the server. Submit the
secret and the administrator's account details to `POST /api/setup/register-admin`.
The file mail provider writes delivery records to `mail/` inside the store
by default. Set `FORUM_MAIL_DIR` to choose a different spool.

Stop the old server before checking a stored schema upgrade. Run the new
binary's migration verifier against the existing store.

```sh
cargo run --locked --bin serve -- verify --migrate ./forum-data
```

## Stored schema

[schema/0001.json](schema/0001.json) is generated and describes how Commons
stores state. The `schema_history_is_current` test checks that it matches the
build.

Until the first real deployment, regenerate it in place whenever the stored
layout changes.

```sh
cargo run --locked --bin serve -- schema schema/0001.json
```

After the first real deployment, keep each released layout and generate the
next numbered file, starting with `schema/0002.json`. Register a migration
step for each change the additive rule refuses.

## Using the engine

[Cargo.toml](Cargo.toml) pins the sync-engine crates to Git revision
`49f342a273fcf944addba1b2f350053cc7223440`. [Cargo.lock](Cargo.lock)
records the resolved dependencies. For more about flows and on-disk
storage, see the pinned [engine README](https://github.com/mit-sdg/sync-engine/blob/49f342a273fcf944addba1b2f350053cc7223440/crates/engine/README.md)
and [journal format](https://github.com/mit-sdg/sync-engine/blob/49f342a273fcf944addba1b2f350053cc7223440/crates/persistence/FORMAT.md).

To upgrade the engine, replace every sync-engine `rev` in `Cargo.toml`
with the same new commit and run `cargo check` to refresh the lockfile.
Update the documentation links to the new revision and run both test suites
with `--locked`.

## Working on the engine at the same time

Create a local `.cargo/config.toml` in the repository root. Substitute the
absolute path to your sync-engine checkout in each entry.

```toml
[patch."https://github.com/mit-sdg/sync-engine"]
app = { path = "/path/to/sync-engine/crates/app" }
codegen = { path = "/path/to/sync-engine/crates/codegen" }
composition = { path = "/path/to/sync-engine/crates/composition" }
concept = { path = "/path/to/sync-engine/crates/concept" }
engine = { path = "/path/to/sync-engine/crates/engine" }
persistence = { path = "/path/to/sync-engine/crates/persistence" }
source = { path = "/path/to/sync-engine/crates/source" }
transport-http = { path = "/path/to/sync-engine/crates/transport-http" }
```

Run `cargo test` from the repository root so Cargo can resolve the local
paths in the lockfile. Keep the config and its lockfile changes local. To
return to the pinned revision, delete `.cargo/config.toml` and run
`cargo check` to restore the Git sources in the lockfile.
