# Rust layer

Applies when the project has a `Cargo.toml`.

The direction for this layer is the Rust toolchain itself, configured strictly and made to run: `rustfmt` for formatting, Clippy with lint levels in `Cargo.toml` for everything the compiler can see, `cargo test` for tests, and cargo-deny for what the compiler does not look at, which is the dependency graph. The compiler and Clippy already catch a great deal, so most of this layer is making sure they are strict and that something fails when they complain.

What this layer has no row for, on purpose:

- **Type checking.** The compiler is the type checker, and Clippy runs it. `cargo check` is a subset of the Clippy command, so a project that runs Clippy needs no separate `cargo check` step.
- **Dead code.** The compiler's `dead_code` and `unused` lints cover private items, and Clippy reports them. Nothing maintained does what knip does for unused public items across a workspace; do not invent a row for it. Unused dependencies have their own entry below.

A workspace is one unit: the toolchain file, `Cargo.lock`, `deny.toml`, `clippy.toml` and the lint levels live at the workspace root, and the status table has one set of rows per workspace root or standalone package, not per member. The detect script prints `rust[<dir>]` for each `Cargo.toml` with its kind. A front end in the same repository gets its JavaScript rows in its own directory as usual.

## Where the toolchain runs

The detect script prints `rust.toolchain`: `host`, `container only`, or `none found`, and a `rust.container[<file>]` line for each Dockerfile or Compose service built on a Rust image.

- **Host.** Run the commands below as written.
- **Container only.** The project chose not to install Rust on the machine. Run every project command through the container, such as `docker compose run --rm <service> cargo ...`, using the service the detect script names, and define the check command so it works that way. Machine-scope rows (rust-analyzer, cargo subcommands on the host, the mise `rust` entry) become asks, with that choice as the reason; do not install Rust on the host to get a row to present. Install the cargo subcommands in the image instead, which is a change to the project's Dockerfile and so an ask.
- **None found.** Check mode still works: statuses come from `Cargo.toml`, `Cargo.lock` and the config files. Say at the top of the report that statuses rest on manifests and nothing was run. Init mode writes configs and stops before verifying; say which verify steps are waiting for a toolchain.

The official `rust` Docker image ships `cargo` and `rustc` without `rustfmt` or Clippy. With the toolchain file below, rustup fetches them on the first `cargo` call in the container; without it, `cargo fmt` fails there. Keep the image tag and the toolchain file on the same version, or every fresh container downloads a second toolchain.

## Toolchain pin

- **Tier:** always
- **Scope:** project config.
- **Present when:** `rust-toolchain.toml` exists at the workspace root with a versioned `channel` and `rustfmt` and `clippy` in `components`, and `rust-version` is set. The detect script prints `rust[<dir>].toolchain_file` and each package's `rust-version`. A file without the components, or no `rust-version`, is partial. The legacy `rust-toolchain` file (a bare channel name) cannot list components: partial, and converting it is an ask.
- **Config:**

```toml
[toolchain]
channel = "1.101"
components = ["rustfmt", "clippy"]
```

  Use the version the project builds with today: the Docker image's tag, the CI version, or the installed `rustc`. Do not raise it as part of the pass.
- **Rules:** this file is the single source of the toolchain version. rustup reads it on every `cargo` call, in CI and in containers, so nothing else names a version. `rust-version` in `[workspace.package]` (inherited with `rust-version.workspace = true`) or in `[package]` states the minimum the code supports, and the resolver picks dependency versions that respect it. The channel may be newer than `rust-version`, never older. With mise, its `rust` entry tracks the channel.
- **Conflicts:** a `channel` of `stable` floats. A new Clippy release can then fail CI without a commit. It is the project's choice; report pinning a version as an ask.

## Cargo.lock

- **Tier:** always, when the workspace has a binary target (the detect script prints `targets=` per package). For a library-only workspace, committing it is a choice: report what the project does and do not insist.
- **Present when:** `rust[<dir>].lock` says `tracked=yes`, and CI passes `--locked`.
- **Wire-up:** `--locked` on every cargo command in CI and in the check command, so a manifest change without a lock update fails instead of resolving silently.

## rustfmt

- **Tier:** always
- **Scope:** project config (the check), since `rustfmt` comes with the toolchain.
- **Present when:** something fails on unformatted code: a hook or a CI step running `cargo fmt --all --check`. Running `cargo fmt` by hand does not count; nothing enforces it.
- **Config:** none. Add a `rustfmt.toml` only to change a default, never to restate them. Most options beyond the basics are nightly-only; do not add those to a project on stable.
- **Verify:** `cargo fmt --all --check` exits 0, or report how many files it lists. Do not reformat them as part of the pass.

## Clippy and lint levels

- **Tier:** always
- **Scope:** project config.
- **Present when:** a `[workspace.lints]` table exists and every member inherits it (or, in a standalone package, a `[lints]` table exists), and CI runs Clippy with warnings denied. The detect script prints `workspace_lints`, `lints_inherited_by` and `lints_not_inherited_by`. Clippy in CI without a lints table is partial, and so is a table some members do not inherit.
- **Config:** lint levels go in `Cargo.toml`, not in `#![deny(...)]` attributes or command-line flags, so every crate and every tool, rust-analyzer included, sees the same levels. In the workspace root:

```toml
[workspace.lints.rust]
unsafe_code = "forbid"

[workspace.lints.clippy]
all = { level = "deny", priority = -1 }
dbg_macro = "deny"
todo = "deny"
unwrap_used = "warn"
expect_used = "warn"
allow_attributes = "warn"
allow_attributes_without_reason = "warn"
```

  and in every member's `Cargo.toml`:

```toml
[lints]
workspace = true
```

  Why each: `all` at deny turns Clippy's default set from advice into a gate, and `priority = -1` lets the named lints below override the group. `dbg_macro` and `todo` keep debugging leftovers and unfinished code out of a merge. `unwrap_used` and `expect_used` are warnings so each panic path is a visible decision; in a web application a stray `unwrap` is a crashed request. The two `allow_attributes` lints are the suppression rule below. `unsafe_code = "forbid"` is the cheap guard for a project with no `unsafe`; leave it out when the detect script's `rust.unsafe` line lists files, and see "Unsafe code" under the asks.

  Add a `clippy.toml` at the workspace root so the two unwrap lints stay out of test code, where a panic is the right way to fail:

```toml
allow-unwrap-in-tests = true
allow-expect-in-tests = true
```

  `clippy::pedantic` as a group is an ask: it is noisy, and much of it is style a team has to agree on. Offer named lints from it when the user reports a recurring mistake.
- **Suppressions stay visible.** With the two `allow_attributes` lints on, a bare `#[allow(...)]` is reported, and the accepted form is `#[expect(lint, reason = "...")]`. An `expect` that no longer fires is itself a warning (`unfulfilled_lint_expectations`), so stale suppressions surface by themselves. This is the Rust counterpart of `nolintlint`.
- **Cargo's own lints.** Cargo checks manifests too: by default it warns about a member that does not inherit `[workspace.lints]` (`missing_lints_inheritance`), an unused dependency, and unused `[workspace.dependencies]` entries. They need no config. A member that should not inherit says so with an empty `[lints]` table.
- **Wire-up:** the lint command, for CI and the check command:

```sh
CARGO_BUILD_WARNINGS=deny cargo clippy --workspace --all-targets --all-features --locked
```

  `CARGO_BUILD_WARNINGS=deny` is Cargo's `build.warnings` setting, and it fails the run on any warning: rustc's, Clippy's and Cargo's own. `-- -D warnings` at the end of the command covers rustc and Clippy only; Cargo's manifest lints still pass. Use the environment variable, and keep `-- -D warnings` only for a toolchain older than 1.97, which ignores the setting. Set it in the command or the CI environment, not as `build.warnings = "deny"` in `.cargo/config.toml`: there it also fails every local `cargo build` and `cargo test` on the first warning, mid-edit.
- **Minimum version:** Rust 1.74 for the `[lints]` table, 1.81 for `#[expect]`, 1.97 for `build.warnings`.
- **Conflicts:** `#![deny(warnings)]` in source (the detect script prints `rust.source_deny_warnings`), or lint levels passed through `RUSTFLAGS` or `build.rustflags` (`config.cargo.rustflags`), are an existing arrangement. Moving them into the lints table is an ask. A member with its own `[lints]` table (`lints=own`) has made a choice; report it.
- **Verify:** run the lint command. Report the count by lint name. Do not add `allow` entries, lower a level, or write `#[expect]` attributes to get to zero; a first run on an existing codebase is expected to report findings, and fixing them is a separate task.

## Tests

- **Tier:** always
- **Present when:** CI runs the tests.
- **Wire-up:** `cargo test --workspace --locked` in CI.
- **Verify:** the same command. Report pass and fail counts.

### cargo-nextest

A faster runner with one process per test and clearer failure output.

- **Tier:** usually, when the workspace has more than a handful of tests or they share state; otherwise ask.
- **Scope:** machine binary, or a binary in the project's image.
- **Present when:** CI or the check command runs `cargo nextest run`, or `.config/nextest.toml` exists.
- **Wire-up:** `cargo nextest run --workspace --locked`. It does not run doctests: when the detect script prints `rust.doctests: yes`, keep `cargo test --doc --workspace --locked` beside it. It exits non-zero when a selection has no tests at all; `--no-tests pass` changes that.
- **Conflicts:** none. `cargo test` keeps working; report nextest as the faster runner.

## cargo-deny

Checks the dependency graph from one `deny.toml`: RustSec advisories, licences, banned and duplicate crates, and where crates come from. This is the supply-chain check, and for an application that compiles in hundreds of crates it is the entry that matters most.

- **Tier:** always
- **Scope:** machine binary (or the project's image), plus `deny.toml` at the workspace root.
- **Present when:** `deny.toml` exists (the detect script prints `config.cargo-deny`) and CI runs `cargo deny check`.
- **Config:** write it by hand. `cargo deny init` produces a long commented template with an empty licence list, which fails every crate.

```toml
[graph]
all-features = true

[licenses]
allow = ["MIT", "Apache-2.0"]
confidence-threshold = 0.8

[licenses.private]
ignore = true

[bans]
multiple-versions = "warn"
wildcards = "deny"
allow-wildcard-paths = true

[sources]
unknown-registry = "deny"
unknown-git = "deny"
```

  The `allow` list is the project's licence policy, not this catalog's. Run `cargo deny list` to see the licences in the graph, and ask the user which to allow; start from the two above only when they have no policy. `[licenses.private]` skips the project's own crates, which applies only to crates with `publish = false`: set that on every crate the project does not publish (the detect script prints `publish=` per package), or each one fails as unlicensed and its path dependencies fail as wildcards. Duplicate versions are a warning, because an application rarely controls them.
- **Wire-up:** `cargo deny check` in the check command. In CI, `EmbarkStudios/cargo-deny-action`, pinned to a major, which needs no toolchain install.
- **Conflicts:** a project on `cargo-audit` (or `rustsec/audit-check` in CI) has made a smaller choice: advisories only. Report cargo-deny as covering that plus licences, bans and sources, and ask. Do not remove the existing step.
- **Verify:** `cargo deny check` runs; the last line names each of the four checks as `ok` or `FAILED`. Report that line and the error count per check. It needs network access for the advisory database on first run. Do not add `ignore` entries or widen the licence list to make it pass.

## Unused dependencies

- **Tier:** usually
- **Present when:** CI or the check command runs `cargo shear`, or the equivalent below.
- **What Cargo already does:** its `unused_dependencies` lint covers `[dependencies]` and `[build-dependencies]` of the packages it builds, and the lint command above fails on it. It does not check `[dev-dependencies]`.
- **Tool:** `cargo-shear`, for what that leaves: unused dev-dependencies, unused `[workspace.dependencies]` entries, and dependencies in the wrong table. It runs on stable, parses the source instead of matching text, and understands workspaces.
- **Wire-up:** `cargo shear --locked`. It exits 1 on a finding. A dependency used only inside a macro is invisible to it; list those under `[workspace.metadata.cargo-shear]` `ignored`, with a comment saying why.
- **Conflicts:** `cargo-machete` does the same job by text search: faster and less exact. A project already running it keeps it. `cargo-udeps` needs nightly; do not propose it to a project on stable.
- **Verify:** `cargo shear --locked`. Report the findings by kind. Do not run `--fix`.

## Duplication

jscpd from `universal.md` covers Rust. Add `**/target/**` to the ignores in `.jscpd.json` when `target/` is not gitignored (the detect script's `gitignore.ignores` line names `target` when it is; if not, propose ignoring it), plus generated code and any vendored crates directory. A Rust project with a front end has a root `package.json` and takes jscpd as a dev dependency; without one, run it as `npx jscpd@5`, or pin it in mise as `"npm:jscpd" = "latest"`.

## Asks

Offer each with its reason, and only when its condition holds.

| Entry | When | What it adds |
|---|---|---|
| Documentation build | library crates, or a workspace whose crates document their API | `RUSTDOCFLAGS="-D warnings" cargo doc --no-deps --workspace --locked` fails on broken intra-doc links. |
| Coverage | the user wants a number | `cargo llvm-cov --workspace --locked --summary-only`. Report the total; setting a threshold is the user's call. |
| cargo-semver-checks | crates published to a registry (`publish=yes` and actually released) | Fails a release that breaks the public API without a major bump. |
| Unsafe code | `rust.unsafe` lists files | Miri for the tests that exercise them (nightly), and `cargo-geiger` for a count across dependencies. With no `unsafe`, the `forbid` line in the lints table is the whole answer. |
| cargo-vet | the user asks for an audit trail | Records who reviewed which dependency version. Heavy; not a default. |
| `clippy::pedantic` | see the Clippy entry | |

## Installing cargo subcommands

Prebuilt binaries, never `cargo install`, which compiles each tool from source for minutes.

- **With mise:** under `[tools]`; see the mise entry for the backend each tool needs.
- **Without mise:** `cargo binstall <tool>`, after installing `cargo-binstall` from its release script. It downloads the release binary and falls back to compiling only when there is none.
- **In an image:** the same `cargo binstall` line in the Dockerfile's development stage.
- **In CI:** `taiki-e/install-action` with a `tool:` list, or the tool's own action where it has one, as cargo-deny does.

These are machine-scope installs: name them before running them.

## CI

When the project has CI, propose one job as an ask, in the project's CI system. On GitHub Actions:

```yaml
steps:
  - uses: actions/checkout@v7
  - uses: actions-rust-lang/setup-rust-toolchain@v2
  - uses: taiki-e/install-action@v2
    with:
      tool: cargo-shear,cargo-nextest
  - run: cargo fmt --all --check
  - run: cargo clippy --workspace --all-targets --all-features --locked
  - run: cargo shear --locked
  - run: cargo nextest run --workspace --locked
  - uses: EmbarkStudios/cargo-deny-action@v2
```

`setup-rust-toolchain` reads `rust-toolchain.toml` when given no `toolchain` input, caches the build through `Swatinem/rust-cache`, and sets `CARGO_BUILD_WARNINGS=deny` by default, which is why the Clippy step needs no flag here. `dtolnay/rust-toolchain` does not read the toolchain file; a project using it names a version in the workflow, which is a second source of the version to report. Pin each action to a major, as the project does for its other actions, so CI does not move under it. Check the action majors against their current releases before writing the file.

## One check command

A Rust project has no `package.json` scripts or Composer scripts of its own. Use the runner the project already has, in this order: a mise task, a `justfile` recipe, a Makefile target, a `check` script in a root `package.json` when the repository has a front end, or a cargo alias in `.cargo/config.toml`. The detect script prints `orchestrator.cargo[<file>]` for each place that already calls cargo, and `config.cargo.aliases`. Do not add a runner only for this; with none, propose the commands as a CI job and a pre-commit hook.

The command runs, in this order so the cheap checks fail first: `cargo fmt --all --check`, the Clippy line with `CARGO_BUILD_WARNINGS=deny`, `cargo shear --locked`, `cargo deny check`, jscpd, and the tests. A cargo alias holds one cargo command and cannot set an environment variable, so it can name the Clippy line but not the whole check. In a repository with a front end, the check command also runs the JavaScript layer's checks, so one command covers both.

When the toolchain is container only, the task wraps each cargo command in the container call, or the whole task runs inside the container; either way it must work on a machine with no `cargo`.

## mise

- **Tier:** usually, when the project already has `mise.toml` or `.mise.toml`; otherwise ask. With a container-only toolchain, the `rust` and `rust-analyzer` entries are asks; the rest do not need Rust on the host.
- **Scope:** project config; the `mise` binary is per machine.
- **Why:** it pins the machine binaries this layer needs per project, and its tasks hold the one check command.
- **Config:** add missing tools under `[tools]`:

```toml
[tools]
rust = "1.101"
cargo-deny = "latest"
cargo-nextest = "latest"
"github:Boshen/cargo-shear" = "latest"
```

  `cargo-deny`, `cargo-nextest`, `cargo-binstall` and `rust-analyzer` are in mise's registry and install as release binaries. `cargo-shear`, `cargo-machete` and `cargo-llvm-cov` are not; use the `github:<owner>/<repo>` backend, which also downloads a release binary. Avoid the `cargo:` backend: it compiles from source, and it needs a host toolchain. Match `rust` to the toolchain file's channel; mise installs it through rustup, which reads the same file.

## Language server

rust-analyzer, used by Serena's `rust` server; see `agent.md` for how it is installed and what a container-only toolchain costs.

## Laravel Rust

A project depending on `laravel-rust` (the detect script names it under `rust[<dir>].frameworks`) is an ordinary Cargo project for this layer, with three things to know:

- A new application already ships `AGENTS.md`, a `CLAUDE.md` that imports it, skills under `.agents/skills/`, and the framework's guides bundled in the crate at the version the project depends on. Read the existing `AGENTS.md` before proposing lines for it, and see `docs-index.md` for what that means for the documentation index.
- It ships its own verification commands (`cargo test`, `cargo fmt`, `cargo clippy --all-targets`, and `npm run check` for the front end). Wire the stricter forms above into those, in place, instead of adding a second set.
- Its front end is Inertia, React and TypeScript on Vite+ (`vite-plus`), so the JavaScript layer applies in the same directory, and the Vite+ rules in `javascript.md` hold.
