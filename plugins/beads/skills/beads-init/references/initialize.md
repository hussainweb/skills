Read this from `beads-init/SKILL.md` when the repo has no `.beads/` yet (or only an empty one;
`bd init` fills an empty directory as if it were absent). The rules and the
settings table in SKILL.md apply throughout; the report template is there too.

# Initialize a repo that has no `.beads/`

## A1. Check the ground

```bash
cd "$(git rev-parse --show-toplevel)"
bd version
[ -z "$(ls -A .beads 2>/dev/null)" ] && echo "no .beads: initialize"   # anything inside means Complete or Bootstrap, see SKILL.md
git status --porcelain          # remember this; init must not change it beyond its own files
git log -1 --format=%s          # remember HEAD; the init commit lands on top of it
```

Settle the issue prefix. Use the argument if one was given, otherwise bd's default, which is
the directory name. If the directory name is long, has punctuation, or is something generic
like `src` or `site`, propose a short one (every issue ID is `<prefix>-<hash>`, so short
wins) and ask; where AskUserQuestion is unavailable, use the directory name and say so in the
report. If the user has said they don't want the editor integrations (CLAUDE.md, `.claude/`,
`.codex/`, `.cursor/`, `.agents/`), add `--skip-agents`; otherwise leave them, since the
request is "the way init does it, with my settings".

Settle the role. Maintainer is the default and the right answer for the user's own repos,
but a fork of someone else's project wants `contributor`, which changes how `bd prime`
frames commits and pushes and is what bd's contributor setup assumes. The two look the same
from inside the directory, so ask rather than guess: one question, maintainer first and
marked as the default, contributor as the alternative, unless the user has already said which
this is (a fork, "I'm contributing to X", an `upstream` remote is a strong hint to at least
ask). Where AskUserQuestion is unavailable, use maintainer and say so in the report. The
role is per clone (it lives in `.git/config`), so this only decides the machine you are on.

Settle the storage (see "Two kinds of storage" in SKILL.md). Use embedded, bd's own
default, without asking. Use server mode only when the request asks for it ("on my beads
server", "server", a host and port). In the report, say that embedded was used by default
and that `/beads-init server` moves the repo to a Dolt server later. For server mode, also
settle:

- **Host and port** of the `dolt sql-server`. Take them from the user; never guess an
  address. A name every machine resolves the same way, not `localhost`, unless the server
  will only ever be reached from this machine.
- **User**, `root` unless the user names one.
- **Password**: ask whether it is already in `BEADS_DOLT_PASSWORD` or
  `~/.config/beads/credentials`. If neither, have the user add it to the credentials file
  (mode 600) themselves, as a section named for the exact `host:port` bd will dial:

  ```ini
  [beads.example.net:3307]
  password = <the password>
  ```

  A server with no password (a loopback-only one) needs nothing.
- **The server is reachable** before init runs, so init does not fail half-way. bd cannot
  test it before the repo is initialized, so use the `dolt` client. It prompts for a
  password and fails without a terminal, unless `DOLT_CLI_PASSWORD` holds it, so feed it
  from the environment without ever putting it on the command line:

  ```bash
  DOLT_CLI_PASSWORD="${BEADS_DOLT_PASSWORD-}" dolt --host <host> --port <port> --user <user> --no-tls sql -q 'SHOW DATABASES'
  # drop --no-tls for a TLS server
  ```

  When the password is only in the credentials file, don't read it out; check the port
  instead (`timeout 3 bash -c '</dev/tcp/<host>/<port>'`) and let init's own connection be
  the login test.

  If the list holds a database with the prefix's name, stop and ask for another prefix.
  Each repo on the server needs its own: init against a taken name reports success, then
  every command fails with `PROJECT IDENTITY MISMATCH`, because the database belongs to
  another repo's project ID. Where only the port check was possible, run `bd list` straight
  after A2. On that error, stop, show it, and ask: undoing init means dropping its commit and
  the `.beads/` it wrote, and that is the user's call.
- **How far away the server is.** bd pays the network round trip once per SQL statement,
  dozens of times per command, so latency decides whether server mode is usable. Measure it
  from where the user works (`ping -c 5 <host>`; where ping is blocked, time the
  reachability command above). Under about 10 ms (same LAN) it costs nothing noticeable.
  Above about 30 ms, tell the user before going on: in reports against bd 1.3, `bd ready`
  took 1.2 to 5 s and `bd update --claim` 3 to 11 s at 34 to 131 ms
  ([#7517](https://github.com/gastownhall/beads/issues/7517)), and at about 80 ms under
  heavy write load `bd create` failed with Dolt's serialization error 1213
  ([#6117](https://github.com/gastownhall/beads/issues/6117)). Offer embedded instead, or
  running bd on the Dolt host over SSH, and go on with server mode only if they still want
  it. One measurement is from one place: if the user also works from farther away (a
  laptop away from home), say the numbers above apply there.

## A2. Run init

```bash
bd init --non-interactive --role <maintainer|contributor> -p <prefix>
# server: add  --server --external --server-host <host> --server-port <port> [--server-user <user>]
git log -1 --format=%s            # expect: bd init: initialize beads issue tracking
git show --stat --format= HEAD    # what it committed
git status --porcelain            # expect: unchanged from A1
```

Init writes and commits `.beads/` (config, hooks, README, `.gitignore`), the root
`.gitignore` block, AGENTS.md and CLAUDE.md (appending a marked section when they exist),
and the editor integrations. It sets `core.hooksPath` to `.beads/hooks` and
`beads.role` in the local git config. Everything it commits is its own; if `git status`
shows something new that is not ignored, stop and look before going on.

For server mode, `--external` tells bd the server is not its to start or stop, and init creates
the database on it. The committed `metadata.json` then carries `"dolt_mode": "server"`, the
host, the port and the database name; there is no `.beads/embeddeddolt/`. If the repo has a
git origin, init also registers it as the database's Dolt remote (`sync.remote` in
`config.yaml`); A3 turns its auto-push off.

## A3. Apply the settings

```bash
bd config set export.auto false            # appends "export:\n  auto: false" to .beads/config.yaml
sed -i -e '$a\' .beads/config.yaml         # newline at EOF only if missing (bd 1.3.0 omitted it)

git check-ignore -q .beads/issues.jsonl || printf '\n# JSONL exports (issues, events, interactions) are derived from Dolt, not source\n*.jsonl\n' >> .beads/.gitignore
git check-ignore -q .beads.gate.lock     || printf '*.gate.lock*\n' >> .gitignore
git check-ignore -q .beads/dolt.gate.lock || printf '*.gate.lock*\n' >> .beads/.gitignore
git check-ignore -q .beads/http_target.json || printf 'http_target.json\n' >> .beads/.gitignore
git check-ignore -q .beads/http_local_metadata.json || printf 'http_local_metadata.json\n' >> .beads/.gitignore

[ "$(git config beads.role)" = <role> ] || git config beads.role <role>   # the role settled in A1
chmod 700 .beads
```

Server mode only, on top:

```bash
bd dolt set host <host> --update-config     # dolt.host in config.yaml (and metadata.json, unchanged)
bd dolt set port <port> --update-config     # dolt.port in config.yaml
bd config set dolt.auto-push false          # see the settings table in SKILL.md
sed -i -e '$a\' .beads/config.yaml
git check-ignore -q .beads/dolt-config.log || printf 'dolt-config.log\n' >> .beads/.gitignore
```

`.beads/.gitignore` carries bd's note not to add negation patterns; these are all positive
patterns, so that is respected. Do not edit anything else in the files bd wrote.

## A4. Rewrite AGENTS.md and CLAUDE.md

Init writes a long beads section into both files (a command cheat sheet, shell tips about
non-interactive flags, context profiles, a session-close protocol) and, for a fresh
AGENTS.md, a second block from the Codex setup. Almost all of it repeats what `bd prime`
prints at session start and what the `beads` skill init installs at
`.agents/skills/beads/SKILL.md` already says. The author wants both files reduced to a short
pointer at that skill, so agents read one thing and it is the thing bd keeps current.

The replacement text is `assets/agents-section.md` in this skill. What to do with it depends
on whether init created the file or appended to one that already existed:

```bash
git show --name-status --format= HEAD | grep -E 'AGENTS.md|CLAUDE.md'   # A = init created it, M = init appended
```

- **Created by init (`A`):** everything in it is init's boilerplate. Replace the whole file
  with the asset.

  ```bash
  cp <skill-dir>/assets/agents-section.md AGENTS.md
  cp <skill-dir>/assets/agents-section.md CLAUDE.md
  ```

- **Appended to by init (`M`):** the rest of the file is the user's. Remove only the two
  marked blocks, trim the blank lines they leave at the end, and append the asset:

  ```bash
  for f in AGENTS.md CLAUDE.md; do
    sed -i -e '/<!-- BEGIN BEADS INTEGRATION/,/<!-- END BEADS INTEGRATION -->/d' \
           -e '/<!-- BEGIN BEADS CODEX SETUP/,/<!-- END BEADS CODEX SETUP -->/d' "$f"
    sed -i -e :a -e '/^\n*$/{$d;N;ba' -e '}' "$f"      # drop trailing blank lines
    printf '\n' >> "$f"
    cat <skill-dir>/assets/agents-section.md >> "$f"
  done
  git diff HEAD~1 -- AGENTS.md CLAUDE.md                # expect: only the appended section
  ```

  If a file already had a beads section of the user's own before init, leave that alone and
  ask whether they want the pointer as well.

Two consequences to know about, neither needing action:

- The pointer carries no `<!-- BEGIN BEADS ... -->` marker on purpose. With a marker, bd
  treats the block as its own and a later `bd setup claude` or `bd setup codex` would
  "upgrade" it back to the long version. Without one, `bd setup <tool> --check` reports
  "exists but no beads section found", which is accurate and harmless; do not run
  `bd setup` to satisfy it, that appends the long block next to the pointer.
- If init ran with `--skip-agents`, there are no files to rewrite and no installed skill to
  point at, so skip this step.

`.cursor/rules/beads.mdc` carries the same long text for Cursor. It is not part of this
request; leave it unless the user asks.

## A5. Amend the init commit

```bash
git add .beads/.gitignore .beads/config.yaml .beads/metadata.json .gitignore AGENTS.md CLAUDE.md
git commit --amend --no-edit
```

The beads hooks run on the amend (`prepare-commit-msg`, `pre-commit`) and add nothing to the
message. Confirm there is still one init commit on top of the earlier HEAD, and that the edited
files are in it:

```bash
git log --oneline -3
git show --stat --format= HEAD | grep -E 'gitignore|config.yaml|AGENTS|CLAUDE'
```

## A6. Verify

```bash
grep -nE '^export:' -A1 .beads/config.yaml           # export: / auto: false (bd config get prints false even when unset)
git check-ignore -v .beads/issues.jsonl .beads/events.jsonl .beads.gate.lock .beads/dolt.gate.lock \
  .beads/http_target.json .beads/http_local_metadata.json
git config beads.role                               # the role settled in A1
stat -c %a .beads                                   # 700
bd ready                                            # runs; no "beads.role" or permissions warning
```

Server mode only, also:

```bash
bd context --json | grep -E '"dolt_mode"|"server_host"|"server_port"|"database"'   # server, the host, port and database settled in A1
grep -nE '^dolt:' -A4 .beads/config.yaml           # host, port, auto-push: false
git grep -nI -i password -- .beads                 # nothing but bd's own comments
```

Then report (template in SKILL.md). Mention that nothing is pushed. For embedded, also say
that the first `bd dolt push` after a git origin exists will itself commit `sync.remote`
into `config.yaml`; that is bd's doing and expected. For server mode, say that other machines
need only a clone, the password in their own environment or credentials file, and
`/beads-init` to wire the clone; and that backups of the server are the server's job. Also
give the latency measured in A1, and that a server holding many beads databases should run
with `GOMEMLIMIT` set (for example `GOMEMLIMIT=4GiB` in its service environment): Dolt's
caches are per database, and without a limit the server's memory grows until something
kills it ([#7287](https://github.com/gastownhall/beads/issues/7287)). Setting it is the
user's job on their server; the skill does not touch the server.
