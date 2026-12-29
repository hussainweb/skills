---
name: batch-interactive-calls
description: Plan multi-step work against a remote host, an API or a secret manager as a few scripts instead of a string of one-line commands, so the user is not asked to authorize the same thing again and again. Use this skill whenever a task will take several commands over SSH on the same host, several calls to the same REST or JSON API (exploring an unfamiliar one, paging through lists, changing something and confirming it), or more than one read from an interactive secret source (`op read`, `op item`, `aws sso`, `gcloud auth`, a keychain, `pass`), and also for a run of `sudo` commands. Use it the moment you notice you are about to wrap a second command in `ssh host ...` or start a second command with the same secret fetch, and whenever the user says they keep getting prompted. Sometimes called "code mode". Not for a single command, and not for writing application code that talks to an API.
metadata:
  authors: "Hussain Abbas"
  version: "0.1.0"
---

# Batch interactive calls

Some commands cost the user something each time they run: a dialog to approve, a finger on a sensor, a password. Reading a secret from 1Password does, and so can every new SSH connection when the key lives in an agent that asks for approval. The agent sees none of this. A task that needs ten things from a server becomes ten `ssh host '...'` commands, and the user approves ten dialogs a few seconds apart.

The fix is in how the work is arranged, not in counting calls. Before the first command, work out which steps you already know you will run, and run those together as one script. Stop only where a result decides what comes next. Fifteen one-liners usually turn into two or three scripts, and that happens by itself once the steps are planned instead of discovered one at a time.

## Plan, then run

1. **List the steps you already know.** "Check the disk, the service status and the recent errors" is three known steps, whatever they return. So is "find the resource, then read its settings".
2. **Put them in one script**, with a label before each part so one output answers every question.
3. **Write the decisions you can state in advance as conditionals.** "Restart it if the status is not `running`" is an `if`, not a reason to stop and look. So is "skip the ones already set", "only if the file exists" and "retry once on a timeout". Have the script print which branch it took and why.
4. **End the script where a result needs judgement**: a choice only the user can make, a change that needs their agreement, or a finding you could not have planned for.
5. **Read the output, then write the next script** the same way.

A script that only looks at one thing and stops is a one-liner in disguise. Let it go as far as the known steps reach: when it finds a list, fetch all of it; when an item refers to another, follow the reference in the same run.

When a step fails inside a script, fix the script and run it again. Do not fall back to running its lines one at a time.

## On a remote host

Send the steps as one script over one connection:

```sh
ssh host 'bash -s' <<'EOF'
cd /srv/pulse
echo "== disk";    df -h / | tail -1
echo "== status";  ./pulsectl status
echo "== errors";  grep ERROR logs/pulse.log | tail -20
echo "== config";  grep -v '^#' pulse.conf | head -40
EOF
```

- `bash -s` with a quoted heredoc runs the script in bash whatever the remote login shell is, and nothing in it is expanded locally.
- Let checks continue past a failure (add `|| true` where a command may exit non-zero). For a change, start with `set -e` so it stops at the first failure.
- A change and its check go together: restart, wait, read the status, all in the one script.
- A condition you can state goes in too:

```sh
status=$(./pulsectl status)
case "$status" in
  running*) echo "== healthy, no restart: $status" ;;
  *)        echo "== unhealthy ($status), restarting"; ./pulsectl restart; sleep 5; ./pulsectl status ;;
esac
```

So "look, and restart it if it's unhealthy" is one connection when the user has already said what unhealthy means and what to do about it, and two when you need to read the findings before choosing. When the work really does need several separate commands on the same host, such as an `rsync` between two checks, reuse one connection instead: `references/ssh.md` has a wrapper that does it.

## With a secret

Fetch a secret once, at the top of the script that uses it, into a variable:

```sh
TOKEN=$(op read "op://Vault/Item/token")
api() { curl -sS -H "Authorization: Bearer $TOKEN" "$BASE$1"; }

echo "== state";     api /state | jq -c .
echo "== resources"; api "/resources?page=1" | jq -c '{meta, first: .data[0]}'
echo "== alerts";    api /alerts | jq -c '.data[] | {id, resourceId, lastSeen}'
```

- The script file holds the reference (`op://...`), never the value. The value stays in memory: not in a temp file, not in a command's arguments where it can be avoided, and never printed.
- Fetch every secret the script needs at the top, so they share one authorization.
- Do not keep a secret on disk to save a prompt in a later script. One read per script is the intended cost.

## Against an API

The same planning applies, and an unfamiliar API is where one-liners multiply fastest. One exploration script can answer what would otherwise take ten probes:

- **Look for a description first.** A wrapper or client in the repository, the vendor's documentation, or an OpenAPI document the API serves (`/openapi.json`, `/swagger.json`) answers most questions without a single guess.
- **Try the candidates together.** Request every endpoint you would have guessed at in one run, printing the status and the shape of each response, not the whole body.
- **Fetch every page** before searching. Look at the first response for paging (`meta.totalPages`, `next`, a cursor, a `Link` header).
- **Find the right method by reading, not by guessing.** A 405 carries an `Allow` header; `OPTIONS` often answers too. Do not send several state-changing requests to see which one works.
- **Change and verify together.** Read the object, send the change, read it back, and print before and after, all in one script. When the API replaces whole objects, build the new body from what you just read.
- **Save full responses** to the scratch directory and read them from there for follow-up questions, instead of asking the API again.

`scripts/apikit.py` is a small standard-library Python helper for these scripts: it reads the secret once and keeps it out of the output, returns a response for every status instead of raising, prints one line per probe, and collects pages. `references/api-scripts.md` shows how to use it and lists the traps (a WAF refusing the default client, redirects, paging). Read it before a task that explores or changes something through an API.

## sudo, logins and other prompts

The same arrangement works for anything that asks the user: run the privileged steps as one `sudo sh -c '...'` or one script, not one `sudo` per line, and run an interactive login (`aws sso login`, `gcloud auth login`) at most once and only when a call has failed for lack of it. If a command hangs with no output, it is probably waiting on a prompt the user has not seen. Stop it and say so; do not retry.

`references/prompt-sources.md` describes how each source decides when to prompt (1Password CLI and SSH agent, hardware keys, `sudo`, cloud logins) and what the user can change on their side. Read it when the user asks why they keep being prompted or how to stop it.

## Limits

- **A conditional is not consent.** An `if` may decide what the user already asked for. A destructive or wider-than-asked change still waits for the user, even when the test for it would fit in the script.
- **Do not weaken anything to avoid a prompt.** No copying keys out of an agent, no disabled host key checking, no tokens left in files.
- **Keep the output short.** A script that prints everything it fetched has moved the problem into the conversation. Print what answers the question and save the rest.
- **Scripts go in a scratch directory**, not the repository. If the same script has been needed more than twice in a project, offer to keep a version there, holding references and no secret values.

When you report, say what ran in each script and what the read-back showed, and where the scripts and saved output are.
