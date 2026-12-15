---
name: beads-init
description: >-
  Set up the beads (`bd`) issue tracker with this author's settings, on either storage: the default embedded Dolt database that syncs through the git origin, or a Dolt server every clone connects to. Covers `bd init` with its commit amended (auto-export off, JSONL and gate-lock files gitignored, role set after asking maintainer or contributor, AGENTS.md and CLAUDE.md cut to a pointer at the beads skill, and for a Dolt server the host and port committed, auto-push off, the password kept out of the repo), `bd bootstrap` on a fresh clone of an embedded repo with the per-clone wiring redone, connecting a fresh clone of a server-mode repo, moving an existing embedded repo onto a Dolt server, and completing a repo that already has `.beads/` but is missing some of that. Invoked only by the user via /beads-init; never trigger this on your own, even when a repo has no `.beads/` or a clone is missing its database.
disable-model-invocation: true
argument-hint: "[issue prefix when initializing | server to move this repo onto a Dolt server]"
allowed-tools: Bash, Read, Grep, Glob, Edit, AskUserQuestion
metadata:
  authors: "Hussain Abbas"
  version: "1.3.0"
---

# Initializing, bootstrapping and completing beads

`bd init` does a lot in one go: it creates `.beads/`, installs git hooks, writes AGENTS.md,
CLAUDE.md and editor integrations, and **commits all of it itself**. There is no flag to skip
the commit (checked against bd 1.4.0), so the way to get the settings this author wants into
that commit is to apply them right after init and amend. `bd bootstrap` is the counterpart
for a clone that already tracks `.beads/`: it clones the Dolt database from the git origin,
but it does not restore the per-clone wiring, and it may edit a tracked file on the way:
ignore patterns it appends are kept and committed, anything else it changes is reverted.
A repo can also sit between the two: `.beads/` and its database exist, but some of what init
would have written is missing (`--skip-agents`, `--skip-hooks`, an init older than the skill
installer, or this skill's settings never applied). `bd init` refuses to run there, and the
pieces it would have written are installed one at a time with `bd setup <tool>`,
`bd hooks install` and `bd config set`, none of which commit.

## Two kinds of storage

Beads keeps its data in Dolt, and a repo uses one of two arrangements. Which one is recorded
in `.beads/metadata.json` as `dolt_mode`, and that file is committed, so every clone gets
the same one.

- **Embedded (distributed), `dolt_mode: embedded`, the default.** Each clone has its own
  database under `.beads/embeddeddolt/`. Clones exchange changes with `bd dolt push` and
  `bd dolt pull` through the git origin, where Dolt keeps its history under
  `refs/dolt/data`. Works offline, needs no server, and a fresh clone needs `bd bootstrap`.
  Two clones only see each other's changes after a push and a pull.
- **Server, `dolt_mode: server`.** One `dolt sql-server` that every clone talks to
  over the MySQL protocol, on the author's own machine or on a host all their machines can
  reach (a VPS, a home server, a tailnet address). There is no local database and nothing to
  push or pull: every write lands on the server the moment it is made, and every clone,
  worktree and agent reads the same rows. A fresh clone needs no bootstrap; it connects with
  the host and port committed in `metadata.json`, and the password comes from the machine,
  never from the repo. The costs: nothing works while the server is unreachable, backing
  it up is the server's job, and every command pays the network round trip dozens of
  times, so a server on the same LAN feels fine and one 30 ms or more away is slow (seconds
  per command) and, under heavy write load, can fail writes. Initialize and Migrate measure it before
  committing to server mode.

The rest of this skill calls them **embedded** and **server**. bd has other server modes
(`--shared-server`, `--proxied-server`) and an experimental HTTP backend (`bd connect`).
This skill supports none of them. If `dolt_mode` is anything other than `embedded` or
`server`, or `backend` is not `dolt`, say what the repo uses and stop.

## Which mode

Decide which mode applies before running anything, from four facts gathered at the repo
root:

```bash
cd "$(git rev-parse --show-toplevel)"
ls -A .beads 2>/dev/null | head -3                   # exists, and not empty?
git ls-files .beads | head -1                        # tracked by git?
grep -o '"dolt_mode": *"[a-z-]*"' .beads/metadata.json 2>/dev/null   # embedded, server, or absent (older init: embedded)
ls -d .beads/embeddeddolt 2>/dev/null                # embedded database present?
```

| `.beads/` | Tracked | `dolt_mode` | Embedded database | Mode |
|---|---|---|---|---|
| missing or empty | – | – | – | **Initialize**: read `references/initialize.md` and follow it. It uses embedded unless the request asks for a server |
| present | yes | `embedded` or absent | no | **Bootstrap**: read `references/bootstrap.md` and follow it, then run the audit in `references/complete.md` |
| present | yes | `server` | – | **Connect**: read `references/connect.md` and follow it, then run the audit in `references/complete.md`. Connect starts by testing the connection, so on a clone that already reaches the server it goes straight to the audit |
| present | yes or no | `embedded` or absent | yes | **Complete**: read `references/complete.md` and follow it. This covers the repo that is fully set up (the audit passes and nothing changes) and the one that is only partly set up |
| present, has `config.yaml` | no | any | no | Broken or half-made (an init that was interrupted, or files copied in). Stop, show `ls -la .beads` and `git status --porcelain .beads`, and ask; do not guess at init or bootstrap |

A fifth mode is chosen by the request, not the table. **Migrate** moves a repo that is
embedded today onto a Dolt server, keeping its issues, history and memories. Use it when
the argument is `server` or the user asks to move, switch or migrate the repo to a Dolt
server: read `references/migrate.md` and follow it, then run the audit in
`references/complete.md`. Never migrate because the table landed on Complete; the switch
changes where every clone reads from, and only the user decides it.

The presence of `.beads/` alone says nothing about the editor integrations, the hooks or the
settings: a `.beads/` without `.agents/skills/beads/` is the Complete case, not a reason to
look for another way to run init.

## Rules that hold throughout

- **Run from the repository root.** `cd "$(git rev-parse --show-toplevel)"` first. `bd`
  finds `.beads/` by walking up, but the files this skill edits are addressed from the root.
- **Never `bd init` over an existing `.beads/`.** Plain init refuses, but `--reinit-local`,
  `--force` and `--discard-remote` destroy local or remote data. A clone needs bootstrap (embedded) or connect (server), not
  init; a partial setup needs Complete; this skill never passes those flags.
  `--init-if-missing` only exits 0 without doing anything, so it is no way in either.
- **Every `bd setup <tool>` runs in this repo's root, once, and only when its `--check`
  failed.** `bd setup` writes into whatever directory it runs in, with or without a beads
  workspace, so running it in a scratch directory to "see what it does" litters that
  directory and tells you nothing about this repo; what each recipe writes is listed in
  `references/complete.md`. Re-running it over a file that already has its section appends
  the long block again.
- **`bd setup <tool> --check` reporting "no beads section found" is the target state, not a
  failure.** The pointer this skill writes carries no `<!-- BEGIN BEADS ... -->` marker on
  purpose, so the check cannot see it. Read the other lines of the check (skill, hooks,
  settings) and ignore that one; never run `bd setup` to satisfy it.
- **Only bd's own files go into bd's commit.** `bd init` commits just what it created, even
  in a dirty tree. Keep it that way: stage the edited files by path, never `git add -A`, so
  the user's unrelated changes are not swept into the init commit.
- **Amend only the commit init just made.** Check that HEAD's subject is
  `bd init: initialize beads issue tracking` before `--amend`. If it isn't (init didn't
  commit for some reason, or this is Complete mode), make a separate commit and say so.
- **Never push.** Report what is unpushed and stop.
- **The server's password never touches the repo or a command line.** It comes from
  `BEADS_DOLT_PASSWORD` or from `~/.config/beads/credentials` under `[host:port]`, on each
  machine. Never write it into `config.yaml`, `metadata.json`, `.beads/.env` or a commit,
  and never pass it as an argument (every local user can read the process list). If the
  user pastes one into the conversation, put it in the credentials file, not in a command.
- **On a server-mode repo, don't `bd dolt push`, `bd dolt pull` or `bd bootstrap`.** There is no
  local database to sync; in server mode those run inside the server's process, against the
  server's own Dolt remote and with the server's credentials. Only Migrate touches the
  server's databases, and only to create the one it restores.
- **Say what bd did, not what it was meant to do.** Quote the file list from
  `git show --stat`, the settings from `.beads/config.yaml`, and the ignore results from
  `git check-ignore`; these are the checks, not the intentions. (`bd config get export.auto`
  prints `false` whether the line is set or merely defaulted, so grep the file.)
- **bd auto-detects a non-TTY and goes non-interactive**, but pass `--non-interactive` and
  `--yes` explicitly so the behaviour does not depend on how the shell was spawned.

## What the author wants and why

| Setting | Where it lives | Why |
|---|---|---|
| `export.auto: false` | `.beads/config.yaml` (committed) | JSONL export is for viewers and interchange, not sync or backup. Off is bd's default, but the explicit line survives a default change and makes the choice visible. |
| `*.jsonl` ignored inside `.beads/` | `.beads/.gitignore` (committed) | `issues.jsonl`, `events.jsonl`, `interactions.jsonl` are derived from Dolt. bd does not ignore them because bootstrap can fall back to a tracked JSONL, but with export off and Dolt data pushed to the origin that fallback is never used. |
| `*.gate.lock*` ignored | root `.gitignore` and `.beads/.gitignore` (committed) | `.beads.gate.lock` in the root and `.beads/*.gate.lock` are runtime locks. bd 1.3 and later ignore them already; verify rather than assume, older inits did not. |
| `http_target.json` and `http_local_metadata.json` ignored | `.beads/.gitignore` (committed) | Per-user files `bd connect` writes for bd's HTTP backend: the server URL and local paths for one machine. This skill does not use that backend, but bd 1.4.0 writes the patterns on init and `bd doctor` requires them, so a repo set up by an older bd gets them added. |
| Ignore patterns bd adds later | `.beads/.gitignore` and root `.gitignore` (committed) | A newer bd may append patterns it now requires, marked `# Added by bd (missing required patterns)` (1.3.1 adds `dolt-server-config.yaml` on bootstrap). They are bd's own files that bd wants out of the repo, so they belong in the ignore file: keep them and commit them, so the next clone's bootstrap finds nothing to add. |
| `beads.role` | `.git/config` (**local, never committed**) | `maintainer` by default. When initializing or completing, ask whether this is the user's own repo or a fork they contribute to, and use `contributor` for the fork; when bootstrapping, it is always `maintainer`; when completing a repo where it is already set, keep it. bd reads the role only from git config, not from `config.yaml`, which is why a fresh clone prints `warning: beads.role not configured (GH#2950)` on every command until it is set again. |
| Editor integrations present | `.agents/skills/beads/`, `.claude/settings.json`, `.codex/`, `.cursor/` (committed) | What `bd init` installs unless `--skip-agents`: the `beads` skill the pointer below refers to, plus the session hooks that run `bd prime`. Without the skill the pointer points at nothing. Unless the user has said they don't want them, they belong in the repo. |
| AGENTS.md and CLAUDE.md are a short pointer | both files (committed) | Init writes a long beads section that repeats what `bd prime` prints and what the installed `beads` skill says. A pointer at `.agents/skills/beads/SKILL.md` keeps one source, the one bd maintains. Initialize and Complete; text in `assets/agents-section.md`. |
| Git hooks installed | `.beads/hooks/` (committed) and `core.hooksPath` (local) | Init installs them unless `--skip-hooks`; a clone has the files but not the config. `bd hooks list` shows which. |
| `.beads/` mode `0700` | filesystem (local) | bd warns on every command when the directory is group-readable. Init creates it 0700; `git clone` creates it with the umask. |

On a server-mode repo, these come on top:

| Setting | Where it lives | Why |
|---|---|---|
| `dolt_mode: server`, `dolt_server_host`, `dolt_server_port`, `dolt_database` | `.beads/metadata.json` (committed) | How every clone finds the server and its database. `bd init --server` writes them; `bd dolt set host\|port <value> --update-config` changes them. Use a name or address every machine resolves the same way (a DNS name or tailnet name, not `localhost`, unless the server will only ever be reached from the machine it runs on). |
| `dolt.host`, `dolt.port` | `.beads/config.yaml` (committed) | The same two values, written by `bd dolt set ... --update-config`, which bd describes as the team-wide default. bd 1.4.0 has also printed a deprecation warning for the port in `metadata.json`; with the value in both places, a later bd that drops it there still finds the server. |
| `dolt.auto-push: false` | `.beads/config.yaml` (committed) | With a git origin, bd registers it as the database's Dolt remote and pushes to it after every write. In server mode that push runs inside the server, with the server's git credentials, once per write from every clone. The server is the source of truth; a copy belongs in a backup the server runs (`dolt backup` there), not in a push from each write. |
| Password | `BEADS_DOLT_PASSWORD` or `~/.config/beads/credentials` `[host:port]` (each machine, **never committed**) | bd never stores it. TLS, if the server uses it, is `BEADS_DOLT_SERVER_TLS=1` in the same place. |
| `dolt-config.log` ignored | `.beads/.gitignore` (committed) | `bd dolt set` appends a line per change to `.beads/dolt-config.log`, a per-machine audit trail. bd 1.4.0 does not ignore it, so a `git add .beads` commits it; the skill adds the pattern. |
| `.beads/dolt-server.port`, an empty `.beads/dolt/` | `.beads/` (local, ignored by bd) | bd writes these on first contact. They are not a database; the data is on the server. |

## Report

```
## Beads <initialized | bootstrapped | connected | migrated | completed> in <repo>

bd <version>, prefix <prefix> (initialize only), storage <embedded | server at host:port, database <name>>

### What bd did
- init committed N files as <hash> "bd init: initialize beads issue tracking": .beads/, hooks, AGENTS.md, CLAUDE.md, <editor integrations>
  | bootstrap cloned database <name> from <origin> (<n> chunks)
  | connect: reached <host:port> as <user>, database <name>, <n> issues; password from <env | credentials file>
  | migrate: backed up <n> issues and <m> memories, restored as database <name> on <host:port>, counts match
  | complete: found <what was missing>; bd setup <tools> wrote <files>; bd hooks install

### Settings applied
- export.auto = false (config.yaml, in the commit)
- .beads/*.jsonl ignored (.beads/.gitignore, in the commit)   | already ignored by bd
- *.gate.lock* ignored (root and .beads/.gitignore)           | already ignored by bd
- http_target.json, http_local_metadata.json ignored (.beads/.gitignore)  | already ignored by bd
- server mode only: dolt.host/port in config.yaml, dolt.auto-push = false (in the commit); password from <env | credentials file>, not in the repo
- beads.role = <maintainer | contributor> (local git config, not committed)
- .beads mode 700
- AGENTS.md and CLAUDE.md reduced to the beads-skill pointer (in the commit; initialize and complete)
- git hooks installed to .git/hooks (bootstrap only)
- committed as <hash> "chore(beads): complete the beads setup" (complete only; or "nothing to commit, already set up")

### Footprint (bootstrap only)
- kept the ignore patterns bd <version> appended to <.beads/.gitignore | .gitignore>, committed as <hash> "chore(beads): ignore <pattern> added by bd bootstrap"
- reverted .beads/config.yaml (bootstrap added sync.remote; bd re-adds it on first push)
- working tree otherwise as before

### Verified
- bd ready runs with no warnings; git check-ignore confirms the six paths; bd setup --check shows skill, hooks and settings present (its "no beads section" line is the pointer, expected)

### Not done
- nothing pushed
- server mode only: the server's backups and its GOMEMLIMIT are not this skill's job; say whether the user has them
- server mode only (initialize, migrate): latency to the server, <n> ms from here
- <prefix or role chosen without asking, --skip-agents not used, hooks skipped at the user's request, ...>
```

Lead with anything that needs the user's attention: a prefix or role chosen by default, a file
bootstrap changed that you reverted or committed, a plan that would have created an empty database, or a
state the decision table told you to stop and ask about.
