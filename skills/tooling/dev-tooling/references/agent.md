# Agent layer

How the coding agent gets language intelligence and tool access. Applies to every project, after the stack layers, because what it configures depends on them.

The direction: Serena is the primary route to language servers, because it works with any MCP client and adds symbol-level editing. An agent's own language server support, where it has any, is an optional extra.

## Translating the commands

The commands here use Claude Code's `claude mcp` CLI as the worked example. Translate each into the running agent's own mechanism, its MCP command or config file, and keep the scope the entry asks for:

- **local** — this user and this project, not committed.
- **user** — this user, every project (for example `~/.gemini/config/mcp_config.json` in Antigravity).
- **project** — committed and shared with the team, in the file the running agent reads: `.agents/mcp_config.json` in Antigravity (`mcpServers`), `.mcp.json` in Claude Code (`mcpServers`), `opencode.json` in OpenCode (`mcp`), or `.codex/config.toml` in Codex (`[mcp_servers.<name>]`). Antigravity does not read `.mcp.json`, and Claude Code ignores `mcpServers` in `.claude/settings.json`.

"The agent's MCP list" means whatever shows the registered servers and whether they connect, such as `claude mcp list`. When the agent has no equivalent of a scope, say so and use the closest one that does not commit a machine-specific path.

## Serena

Wraps language servers as an MCP server, giving the agent symbol search, references and symbol-level edits.

Serena has two parts, both committed with the project:

1. **The registration**, which tells the agent to start Serena for this project.
2. **The project config**, `.serena/project.yml`.

Nothing is installed per machine. The registration runs Serena through `uvx`, which fetches and caches it on first use, so every machine and every teammate gets the same server from the repository alone; `uv` is the only prerequisite.

### The registration

- **Tier:** always
- **Scope:** project, committed in the running agent's shared MCP config (`.agents/mcp_config.json` in Antigravity, `.mcp.json` in Claude Code, `opencode.json` in OpenCode, `.codex/config.toml` in Codex). Not local scope: a local registration has to be repeated on every machine and every clone, and leaves teammates without the tool. Not user scope: that starts Serena in every repository the user opens.
- **Present when:** the project's shared MCP config for the running agent has a `serena` server (the detect script prints `agent.mcp[<file>]`). A `serena` server at local or user scope instead counts as conflicting: move it into the project config and remove the private one (`claude mcp remove serena -s local`).
- **Register:** merge this entry into the running agent's project MCP config (`.agents/mcp_config.json` or `.mcp.json` shown below; translate the outer shape for `opencode.json` or `.codex/config.toml`):

```json
{
  "mcpServers": {
    "serena": {
      "command": "uvx",
      "args": ["-p", "3.13", "--from", "serena-agent", "serena", "start-mcp-server", "--context", "claude-code", "--project-from-cwd"]
    }
  }
}
```

  `--project-from-cwd` activates the project the agent starts the server in (it looks for `.serena/project.yml` or `.git`), so the entry holds no machine-specific path. Claude Code starts project servers from the repository root.
- **Context:** `--context` tells Serena which agent it serves, so it turns off the tools that duplicate the agent's own. Use the context named after the running agent, such as `claude-code`, `codex` or `copilot-cli`; `serena context list` shows them all. When none matches, use `ide`.
- **Verify:** pipe an MCP `initialize` request into the entry's command from the project root and confirm it answers, then check the agent's MCP list shows `serena` connected after the user approves the project server.
- **A global install** (`uv tool install -p 3.13 serena-agent`) is not needed. If the user has one, `uvx` may reuse it; upgrading it (`uv tool upgrade serena-agent`) is a machine-scope action to name before running.

### The project config

- **Tier:** always
- **Scope:** config, `.serena/project.yml`.
- **Present when:** `.serena/project.yml` exists and its `language_servers` list covers every detected layer that has a server. A file that misses a layer counts as partial; Serena only auto-detects the most prominent language.
- **Running Serena's CLI:** the `serena project …` commands below need the program. Without a global install, run each through uvx, such as `uvx -p 3.13 --from serena-agent serena project create …`.
- **Create:** pass every server explicitly rather than relying on inference:

```sh
serena project create --language typescript --language php .
```

  Serena 1.7 writes the list under `language_servers:`, while some docs show `languages:`. The key has changed between releases, so read the file the installed version generates and edit that key in place; never hand-write the file from memory.
- **Server per layer** (identifiers verified against Serena 1.7.0; confirm with `serena project create --help` after an upgrade):

| Layer | Server | Note |
|---|---|---|
| typescript, javascript | `typescript` | `typescript_vts` (vtsls) is the alternative. |
| php, drupal, laravel | `php` | Intelephense. `php_phpactor` is the open-source alternative. |
| python | `python_ty` | Uses ty, matching the Python layer. |
| go | `go` | gopls, which must be on `PATH`; see `go.md`. |
| dart | `dart` | Built-in Dart Analysis Server; needs `dart` on `PATH`; see `dart.md`. |
| rust | `rust` | rust-analyzer, with `cargo` and `rustc` on the host; see the Rust note below. |
| css with SCSS | `scss` | Ask; useful when the theme is maintained here, noise when the SCSS is vendored. |
| drupal | `yaml` | Optional; useful for services and routing files. |

- **Rust:** Serena's `rust` server runs rust-analyzer on the host. It looks for the rustup component first, because that one matches the project's toolchain, and when rustup is there without it, Serena runs `rustup component add rust-analyzer` itself on first start; say so, since that changes the machine. Without rustup it takes a `rust-analyzer` on `PATH`, such as one pinned in mise. Do not add `rust-analyzer` to the `components` in `rust-toolchain.toml` for this: CI and every container would download it too. The first start on a large workspace takes minutes, while rust-analyzer loads the dependency graph and runs build scripts.

  rust-analyzer does not work alone. It calls `cargo` to find the workspace and `rustc` for the target's settings, so a standalone binary on a host with neither starts and resolves nothing. When the detect script prints `rust.toolchain: container only`, the `rust` server is therefore an ask, and the ask is really "install Rust on the host", which the project chose not to do. Give the cost of declining in one line: no symbol search, references or symbol-level edits for Rust through Serena, so the agent works from Grep (and Semble, if installed), and learns about errors only by running the check command in the container. That is slower per edit but complete. Leave `rust` out of `language_servers` in that case, so the health check does not fail on every machine.
- **Git:** commit `project.yml`, which Serena writes to be versioned. The first `serena project index` writes `.serena/.gitignore` with `/cache` and `/project.local.yml`; add `/logs` to it, because `health-check` writes logs there and Serena does not ignore them. If the project was created but never indexed, write that file yourself with all three lines. `.serena/memories/` stays tracked by default; leave that choice to the user.
- **Index:** `serena project index` builds the symbol cache. Run it after creating the config in a large codebase; say it can take minutes.
- **Verify:** `serena project health-check` passes. Report any server that fails to start; a missing runtime such as Node or PHP is the usual cause.

## Agent-native language servers

Some agents can run language servers themselves. They give diagnostics after every edit and read-only navigation, but no symbol editing, and only that agent benefits. Serena stays the default because it works with every MCP-capable agent; agent-native servers are an extra on top.

- **Tier:** ask, and only when the running agent supports them and they add something Serena does not cover in this project: automatic diagnostics after each edit that the user wants, or a server Serena cannot run, such as a framework-aware one like `laravel-lsp`. When Serena and the project's check command already cover the layers, skip the row.
- **Where it lives:** agent-native wiring that has to be declared in a plugin or extension is the user's own tooling, not the project's. Do not add a plugin to the project; propose it for the user's plugin collection (for this user, the `hussainweb/skills` repository) and build it only when asked. Servers should run from the project's own dependencies, such as `${CLAUDE_PROJECT_DIR}/vendor/bin/laravel-lsp` or `${CLAUDE_PROJECT_DIR}/node_modules/.bin/tsc` with `--lsp --stdio`, so the plugin carries no binaries and works across projects.
- **Example, Claude Code:** language servers come only as plugins, declared in a `.lsp.json` at the plugin root (or `lspServers` in `plugin.json`); `lspServers` is not a settings key, and Claude Code rejects it in `.claude/settings.json`. Each entry takes `command`, `extensionToLanguage` and optionally `args`, `env`, `workspaceFolder` and timeouts; unknown keys make the whole file be skipped. `${CLAUDE_PROJECT_DIR}` and `${CLAUDE_PLUGIN_ROOT}` substitute in `command` and `args`. The servers run only in terminal sessions. Official plugins (`typescript-lsp`, `php-lsp`, `pyright-lsp`, `gopls-lsp`) need their binary on `PATH`.

```json
{
  "laravel": {
    "command": "${CLAUDE_PROJECT_DIR}/vendor/bin/laravel-lsp",
    "extensionToLanguage": { ".php": "php", ".blade.php": "blade" }
  }
}
```

  When two enabled servers claim the same extension, the first registered wins and the other is skipped with a warning, so pick one server per extension. Whether a compound extension like `.blade.php` matches is unverified; check the agent's plugin errors after enabling it. For Dart/Flutter, the built-in LSP command is `dart language-server --protocol=lsp` (nothing extra to install when `dart` is on `PATH`).

## Semble

Searches code by meaning, such as "where is authentication handled?", and returns the matching chunks instead of whole files. It fills the gap between Serena, which needs a symbol name, and Grep, which needs the literal text. It runs on CPU with a small local model: no API keys, no GPU, no server to run.

- **Tier:** ask, when the codebase is large or the user did not write most of it, such as an inherited Drupal or Laravel site. Skip it for a small project the user knows well; Grep and Serena already cover that. It is still before 1.0, so it is not a default.
- **Scope:** machine. The program, the sub-agent and the per-repository index cache all live outside the project, so nothing is committed. Name it as a machine-scope install before running it.
- **Present when:** `semble` is on `PATH` (the detect script prints `bin.semble`) and the agent has the `semble-search` sub-agent (in Claude Code, `~/.claude/agents/semble-search.md`) or a `semble` MCP server.
- **Install:** `--agent` names the running agent; `semble install --help` lists the ones it supports. In Claude Code:

```sh
uv tool install semble
semble install --agent claude --type subagent --yes
```

  Prefer the `semble-search` sub-agent over the MCP server: it keeps search results out of the main context and adds no tools to every session. Install the MCP server (`--type mcp`, user scope) when the user asks, or when the agent has no sub-agents.
- **Upgrade:** `semble install` pins the installed version into what it writes, so after `uv tool upgrade semble` rerun the install command to update the pin.
- **Ignored files:** Semble skips whatever `.gitignore` ignores, plus `node_modules` and similar. In a Drupal project that means core and contrib are not indexed, which suits searching custom code. Add a `.sembleignore` (gitignore syntax) only for generated code the project commits.
- **Verify:** `semble search "<a concept from this project>" .` returns snippets from the project's own code. The first run downloads the model, so it needs network access.

## Framework agent guidance

Some frameworks ship their own guidance packages for agents: guidelines, skills and sometimes an MCP server. They live in the framework catalogs, because they install through the framework's package manager:

- Drupal: `drupal/ai_best_practices`, in `drupal.md`.
- Laravel: Laravel Boost, in `laravel.md`.
- Laravel Rust: nothing to install. A new application ships its guidance; see `rust.md`.

The first two manage a marked region inside `AGENTS.md` and leave the rest of the file alone. They may also write agent-specific files such as `CLAUDE.md`; `AGENTS.md` stays the one place for guidance, and those files only refer to it. When the project already has hand-written agent files, read them first and say what the package will add.

## Documentation index

A [Grounded Docs](https://github.com/arabold/docs-mcp-server) server indexes documentation by library version and serves search over MCP, so the agent answers from the docs for the version the project uses instead of from training data. It matters most for frameworks newer than the model's knowledge. The user runs the server themselves; this catalog has no URL for it.

- **Tier:** ask, when no such server is registered and the project uses a framework with a recipe in `docs-index.md`. Give the reason in terms of this project: name the frameworks and versions the server would index, such as "Laravel 12 and Next.js 16 have recipes". Say the user needs a server running; the skill cannot start one. If they decline, do not offer it again in the same session.
- **Present when:** the agent's MCP list shows a server whose tools include `search_docs` and `scrape_docs`. The name is the user's choice; `grounded-docs` is the suggestion.
- **Register:** ask for the server's MCP URL, the one ending in `/mcp`. If the user gives an `/sse` URL, ask for the `/mcp` one instead: the SSE transport is deprecated. Register it at user scope, since one server serves every project. In Claude Code:

```sh
claude mcp add --scope user --transport http grounded-docs <url>
```

  Use project scope only when the user says the team shares the server. With authentication enabled on the server, the client needs a bearer token; follow the server's authentication docs rather than putting a token in a committed config.
- **Read-only endpoint:** if the user runs a second instance in read-only mode, which offers search but no scrape or remove tools, register that one for everyday sessions and use the full one only for indexing.
- **Before the first index:** vector search needs an embedding model configured on the server before documentation is indexed; documentation indexed without one gets no vectors until it is scraped again. Mention it once. Without embeddings, search matches words only, and a query phrased differently from the docs misses.
- **Index:** follow `docs-index.md` for the detected frameworks. Each scrape is an ask, because the index is shared by everyone who uses the server.
- **Verify:** the agent's MCP list shows the server connected, and `list_libraries` answers.

## MCP servers from project tools

Register these at project scope, in the config the team shares. The entries below are in the `mcpServers` JSON shape of Claude Code's `.mcp.json`; carry the command and arguments over to the agent's own format. Merge into an existing file; never overwrite it. Put them only where the agent reads MCP servers from: Claude Code, for one, ignores `mcpServers` in `.claude/settings.json` without an error.

### Fallow

- **Tier:** usually, when Fallow is installed in the root package or a workspace root. When it is installed only in a subpackage, such as a theme, the MCP entry would run from the repository root and download Fallow instead of using that install; make it an ask and say why.
- **Entry:** a dev-dependency install is not on `PATH`, so call it through the package manager:

```json
{
  "mcpServers": {
    "fallow": { "command": "npx", "args": ["--yes", "--package", "fallow", "fallow-mcp"] }
  }
}
```

  With pnpm use `"command": "pnpm", "args": ["exec", "fallow-mcp"]`. In a DDEV project, the agent still starts the server on the host, so Node must be available there.
- **Verify:** the agent's MCP list shows `fallow` connected, after the user approves the project server.

### Storybook

Lets the agent list components, read their documentation and stories, preview stories and run component tests, so it uses the design system's components as documented instead of guessing from code.

- **Tier:** ask, in a package that has `storybook` as a dependency. The detect script lists it.
- **Install:** `npx storybook add @storybook/addon-mcp`, run in that package.
- **Register:** the server runs inside Storybook's dev server, by default at `http://localhost:6006/mcp`. Register it at project scope so the team shares it, adjusting the port to the project's Storybook port. In Claude Code:

```sh
claude mcp add --scope project --transport http storybook http://localhost:6006/mcp
```

- **Constraint:** it only answers while Storybook's dev server runs. Say so in the report.

### Sentry Spotlight

Gives the agent the errors, logs and traces of the locally running app, so it can debug without the user pasting logs.

- **Tier:** ask, in a project whose code uses a Sentry SDK (the detect script lists `@sentry/*` packages). Without a Sentry SDK sending events, Spotlight has nothing to show.
- **Register:** it runs on the host, so register it at local scope. In Claude Code:

```sh
claude mcp add sentry-spotlight -- npx -y --prefer-online @spotlightjs/spotlight@latest mcp
```

- **Using it:** the app must send events to Spotlight, either by starting it with `spotlight run <dev command>` or by setting `SENTRY_SPOTLIGHT=1` in the development environment. Propose the one that fits the project's dev command.

### gopls

gopls has an MCP mode that gives the agent Go-specific tools, among them workspace symbol search, a file's context, a package's API, symbol references and diagnostics for edited files. It overlaps with Serena's `go` server; it adds diagnostics and Go-aware package summaries, and it costs a second gopls process.

- **Tier:** ask, in a project with the `go` layer. Offer it when the user does not use Serena, or wants diagnostics after every edit.
- **Entry:** it needs only `gopls` on `PATH`, so it can be shared at project scope:

```json
{
  "mcpServers": {
    "gopls": { "command": "gopls", "args": ["mcp"] }
  }
}
```

- **Guidance:** propose one line in `AGENTS.md` telling agents to run the diagnostics tool on edited Go files before running the tests, and to check symbol references before renaming or removing an exported symbol. Without it, agents fall back to Grep.
- **Verify:** the agent's MCP list shows `gopls` connected, after the user approves the project server. An old gopls without the `mcp` subcommand fails here; upgrade it as a machine-scope action.

### Dart & Flutter (`dart mcp-server`)

Built into the Dart SDK. Gives the agent `dart analyze`, `dart fix`, `dart format`, `dart test`, `pub.dev` search, package URI reading (Dart 3.11+), and — when a Flutter app is running via the Dart Tooling Daemon (DTD) — live widget-tree inspection, hot reload, and runtime errors. Complements Serena's `dart` server rather than duplicating it.

- **Tier:** usually, in a project with the `dart` layer.
- **Minimum version:** Dart 3.9 (Flutter 3.35). An older `dart` binary on `PATH` lacks the `mcp-server` subcommand and reads as `outdated`. Dart 3.11+ (Flutter 3.41+) adds package-URI reading (`read_package_uris`).
- **Entry:** needs only `dart` on `PATH`, so share it at project scope:

```json
{
  "mcpServers": {
    "dart": { "command": "dart", "args": ["mcp-server"] }
  }
}
```

- **Verify:** pipe an MCP `initialize` request into `dart mcp-server` (or check the agent's MCP list shows `dart` connected after the user approves the project server).

### Laravel Boost

Registered by `php artisan boost:install`; see `laravel.md`. Do not add it by hand unless the installer's entry fails.
