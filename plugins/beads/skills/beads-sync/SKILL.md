---
name: beads-sync
description: Sync an embedded beads (`bd`) database with its Dolt remote and say what moved, or show how this machine stands against the remote without changing anything. Use whenever the user asks to sync, push or pull beads, asks whether this machine has everything ("is beads up to date?", "did my laptop's beads arrive?", "what's unpushed?", "am I in sync?"), wants to know which beads differ from the remote, or reports that `bd sync` said nothing useful. Runs the plugin's `bd-sync-report` script in place of a bare `bd sync` or `bd dolt pull`, whose output is the same whether or not anything arrived. Not for setting up a remote or a fresh clone (that is beads-init), and not for resolving a merge conflict by itself.
allowed-tools: Bash, Read
metadata:
  authors: "Hussain Abbas"
  version: "1.0.0"
---

# Syncing beads and seeing what moved

`bd dolt pull` prints "Pull complete." and `bd sync` prints "Sync complete." whether ten
beads arrived or none, so their output cannot tell the user that this machine is level with
the others. The plugin ships a script that can: `bin/bd-sync-report`, two directories up
from this skill (`<skill-dir>/../../bin/bd-sync-report`). Use it for every sync and every
"am I up to date?" question, and relay what it prints.

## The three modes

```bash
<skill-dir>/../../bin/bd-sync-report status   # ahead/behind only; changes nothing
<skill-dir>/../../bin/bd-sync-report diff     # which beads differ, by side; changes nothing
<skill-dir>/../../bin/bd-sync-report          # sync: pull, merge, push, then report
```

Pick by what was asked:

- **"Am I up to date?", "is anything unpushed?"** Run `status`. Run `diff` as well when the
  counts are not both zero, so the answer names beads and not only numbers.
- **"What differs?", "what would a sync do?"** Run `diff`.
- **"Sync", "push my beads", "pull"** Run the sync. There is no need to run `status` first
  or `bd sync` a second time: one run that ends `ahead: 0` and `behind: 0` is proof.

Run from inside the repository, or pass a directory as the last argument.

## Reading the output

One `key: value` line per fact:

| Line | Meaning |
|---|---|
| `state: ok` | The remote answered. For a sync: it pulled and pushed |
| `state: offline` | The remote could not be reached. Nothing is lost: local writes stay here and go out with the next sync. The counts are from the last time it answered |
| `state: conflict` | `bd sync` halted on a merge conflict; nothing was pushed and the local database is as it was. Exit status 2 |
| `state: busy` | Another sync is running, or this one ran out of retries. Nothing to do but try again later |
| `state: unknown` | The check of the remote itself failed or timed out, which says nothing about the remote. Exit status 1. Run it once more; if it fails again, say so |
| `state: skipped` | Nothing to sync here; the `note:` says why (not a beads workspace, beads on a Dolt server, no Dolt remote yet) |
| `state: error` | `bd sync` failed although the remote answers. Run `bd sync` to see its own message |
| `ahead: N` / `behind: N` | Dolt commits only here / only on the remote |
| `in:` / `out:` | A bead that arrived / was sent: `+` new, `~` changed (with the field), `-` gone. New comments are counted, `~ <id> (2 new comments)`, and memories are listed as `memory:<key>`; both need the `dolt` client, and go unlisted without it |
| `here:` / `there:` | (`diff`) a bead changed only on this machine / only on the remote |
| `note:` | Anything else, in words |

## Rules

- **Report what the script printed, not what a sync should have done.** Give the state,
  the two counts, and the beads by id and title. When nothing moved, say so in one line.
- **State the two limits when they matter.** The counts are commits, not beads: bd commits
  once per write, so one bead edited three times reads as 3. And the comparison is with the
  remote: work left unpushed on another machine cannot be seen from here, only synced from
  there.
- **Don't run the sync while other agents in this repository are working.** It holds the
  database for as long as the network takes, and their `bd` commands wait for it. `status`
  and `diff` hold it only briefly.
- **On `conflict`, stop.** Show the note, run `diff` to show what each side has, and ask
  the user how they want to reconcile it. Do not delete, rename or re-create beads to make
  the conflict go away, and do not retry: it halts the same way every time. The usual cause
  is the same child id made on two machines (`diff` says so when it sees one).
- **On a Dolt server there is nothing to sync.** The script says so and stops; every write
  is already on the server.
- **This pushes bead data, not code.** A sync publishes beads to the Dolt remote. It is not
  a `git push`, and it changes nothing about when code may be pushed.
