Read this from `beads-init/SKILL.md` when `.beads/` is tracked and `metadata.json` says
`"dolt_mode": "server"`: a clone of a repo whose issues live on a central Dolt server. The
rules and the settings tables in SKILL.md apply throughout; the report template is there too.

# Connect a clone to the central server

There is no database to clone. The committed `metadata.json` and `config.yaml` already say
where the server is and which database is this repo's; a clone needs the password on this
machine and the per-clone wiring that lives in `.git/`. Never run `bd bootstrap` or
`bd init` here: bootstrap would build a local database beside the server, and init would
make a new project.

## N1. Check the ground

```bash
cd "$(git rev-parse --show-toplevel)"
bd version
bd context --json | grep -E '"dolt_mode"|"server_host"|"server_port"|"database"'
git status --porcelain > /tmp/beads-connect-before
chmod 700 .beads
```

Tell the user which host, port and database the repo names. If they do not recognise the
host, stop: connecting sends this machine's credentials to it.

## N2. Reach the server

```bash
bd dolt test                 # the connection
bd list --limit 1            # opens this repo's database for real: login, database, project identity
```

- **Both work:** go to N3.
- **`PROJECT IDENTITY MISMATCH`:** the server holds a database of that name that belongs to
  another project. Stop and show the error; the repo or the server is not what the user
  thinks it is.
- **Refused or timed out:** the server is down, or this machine cannot reach the host (VPN,
  tailnet, firewall). Say which and stop; nothing local fixes it.
- **Access denied:** the password is missing or wrong. Ask the user to put it in
  `BEADS_DOLT_PASSWORD` or in `~/.config/beads/credentials` (mode 600) under a section
  named for the exact `host:port` from N1, then run `bd dolt test` again. Never take the
  password into a command line or a file in the repo.
- **TLS errors:** the server wants TLS; `BEADS_DOLT_SERVER_TLS=1` in this machine's
  environment.

## N3. Redo the per-clone wiring

```bash
git config beads.role maintainer     # unless already set, or the user says this clone is a contributor's
bd hooks install
bd hooks list
```

If the user has said they don't want the git hooks, skip `bd hooks install` and say so.

## N4. Verify

```bash
bd ready                                                     # runs; no warnings
bd list --limit 3                                            # the same issues the other clones see
git status --porcelain | diff /tmp/beads-connect-before -    # empty: only ignored files were added
```

bd adds `.beads/dolt-server.port` and an empty `.beads/dolt/` on first contact; both are
ignored by bd's own `.gitignore`. If `git status` shows anything else, look before going on,
as in Bootstrap's B4.

## N5. Audit the rest

Run the audit in `references/complete.md` from C2 onwards, including its central checks. On
a repo this skill set up it passes and changes nothing, and the report says "connected".
