Read this from `beads-init/SKILL.md` when the user asks to move a repo that is embedded
today onto a central Dolt server. The rules and the settings tables in SKILL.md apply
throughout; the report template is there too.

# Move an embedded repo to the central server

The database moves whole, with its Dolt history and memories, as a Dolt backup: back up
the embedded database, restore the backup on the server under the same database name, point
the committed `metadata.json` at the server, and commit. bd has no single command for this
(`bd init` refuses an existing `.beads/`, and `bd dolt set host` works only in server mode),
so these steps do it with bd's own pieces. Measured on bd 1.4.0 and Dolt 2.8.

The project ID travels inside the database, so the restored copy passes bd's identity check
without edits. What does not travel is every other clone's local database: from the commit
in Z6 on, those copies are stale, and a write made in one after Z2 is left behind.

## Z1. Check the ground and settle the server

```bash
cd "$(git rev-parse --show-toplevel)"
bd version
bd context --json | grep -E '"dolt_mode"|"database"'   # embedded, and the database name, which is kept
ls -d .beads/embeddeddolt                              # the database being moved
git status --porcelain .beads                          # clean; stop and ask if not
git status --porcelain > /tmp/beads-centralize-before
```

Settle host, port, user and password exactly as Initialize's A1 does for central, including
the reachability check. The database name is fixed (`dolt_database` in `metadata.json`); if
the server already holds a database by that name, stop and ask. Two repos cannot share one.

Ask the user one more thing before going on: whether other clones or machines have
unpushed beads work. Each should `bd dolt push` first (when the repo syncs through a Dolt
remote) and stop writing until it has connected to the server.

## Z2. Bring this database up to date

```bash
bd dolt remote list          # a remote means other clones may have pushed
bd dolt pull                 # only when there is one
bd count --by-status         # the baseline Z5 compares against
bd memories --json | python3 -c 'import json,sys; print(sum(isinstance(v, str) for v in json.load(sys.stdin).values()))'   # memories
```

## Z3. Back up the embedded database

Write the backup outside the repo, to a directory the server can read. When the server runs
on this machine, any local path works. When it runs on another host, back up locally and copy
the directory to that host (`scp -r`, `rsync`), or use a location both can reach.

```bash
bd backup init <backup-dir>
bd backup sync
bd backup remove             # unregister it again: the registration is per-clone files in .beads/ that bd does not ignore
```

## Z4. Restore it on the server

On the server, as a user allowed to create databases, restore the backup under the same
database name. With the `dolt` client, from this machine or the server host:

```bash
DOLT_CLI_PASSWORD="${BEADS_DOLT_PASSWORD-}" dolt --host <host> --port <port> --user <user> --no-tls \
  sql -q "CALL dolt_backup('restore', 'file://<backup-dir as the server sees it>', '<dolt_database>')"
```

The path is read by the server process, so it is the path on the server's host. If the
user would rather run this themselves on the server, give them the line and wait.

## Z5. Point the repo at the server

`metadata.json` switches by hand, since bd will not set a host in embedded mode; then bd's
own commands record host and port in `config.yaml` and turn auto-push off:

```bash
python3 - <<'PY'
import json
p = '.beads/metadata.json'
d = json.load(open(p))
d.update(dolt_mode='server', dolt_server_host='<host>', dolt_server_port=<port>)
json.dump(d, open(p, 'w'), indent=2)
open(p, 'a').write('\n')
PY
bd dolt set host <host> --update-config
bd dolt set port <port> --update-config
bd config set dolt.auto-push false
sed -i -e '$a\' .beads/config.yaml
git check-ignore -q .beads/dolt-config.log || printf 'dolt-config.log\n' >> .beads/.gitignore   # bd dolt set's log

bd context --json | grep -E '"dolt_mode"|"server_host"|"server_port"'   # server, host, port
bd count --by-status          # the same numbers as Z2
bd memories --json | python3 -c 'import json,sys; print(sum(isinstance(v, str) for v in json.load(sys.stdin).values()))'
bd list --limit 3
```

If the counts differ, or bd reports `PROJECT IDENTITY MISMATCH`, stop: restore the
original `metadata.json` (`git checkout -- .beads/metadata.json .beads/config.yaml .beads/.gitignore`), which
puts the repo back on its embedded database, and show the user what differed.

## Z6. Commit

```bash
git diff -- .beads/metadata.json .beads/config.yaml .beads/.gitignore   # dolt_mode, host, port; dolt.host, dolt.port, auto-push; dolt-config.log
git add .beads/metadata.json .beads/config.yaml .beads/.gitignore
git commit -m "chore(beads): move the beads database to the central server" \
  -m "Issues, history and memories restored on <host>:<port> as <dolt_database>; every clone now reads and writes there."
git status --porcelain | diff /tmp/beads-centralize-before -   # empty
```

## Z7. What stays behind

- `.beads/embeddeddolt/` is still on disk (ignored). It is the pre-move copy and the way
  back; tell the user they can delete it once they trust the server, and do not delete it
  yourself.
- The backup directory from Z3: the user's to keep or delete.
- `refs/dolt/data` on the git origin, if the repo pushed there, stops changing. Leave it.
- Other clones: once they pull this commit, bd talks to the server. Each needs the password
  on its machine and `/beads-init`, which lands on Connect.

Then run the audit in `references/complete.md` from C2 onwards, including its central
checks, and report "centralized".
