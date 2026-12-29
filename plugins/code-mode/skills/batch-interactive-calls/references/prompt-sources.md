# Prompt sources

How each source of prompts behaves, and what to suggest when prompts keep coming across turns. The 1Password facts were checked against 1Password CLI 2.44 and 1Password's documentation in December 2026; setting names are those of 1Password 8.12.50 and later.

Everything under "worth suggesting" is the user's decision and the user's setup. Describe it; do not change their settings.

## 1Password CLI (`op`)

- **Why it prompts.** With the desktop app integration, an authorization belongs to one terminal session. It lasts until ten minutes pass with no use, twelve hours at most, and on macOS and Linux it covers the sub-shells of that session. An agent that starts a new shell for every command may not share a session between commands, so each `op` call can ask again. There is no setting that makes the window longer.
- **Read once.** `op read --no-newline op://vault/item/field` prints one field. `apikit` runs exactly that, once per process.
- **Several at once.** `op run` scans the environment and any `--env-file` for `op://` references, resolves them all, and runs a command with the values in its environment. Values printed by that command are masked unless `--no-masking` is given. The masking is best effort.
- **Files.** `op read --out-file path` writes with mode 0600. Prefer memory; use a file only when a tool insists on one, and delete it in the same script.
- **Templates.** `op inject` fills a file that contains secret references. Use it for a config file a tool must read, not as a way to put secrets on disk for later.
- **Writing back.** `op item create` and `op item edit` take field values as arguments, which other processes can see. Pipe a JSON item template to standard input instead: `op item create --vault <vault> -` reads one, and so does `op item edit <item>`.
- **Failures.** "Not signed in" or an expired session is the user's to fix. Say which command they need to run and wait; do not run a sign-in yourself, and do not retry in a loop.

Worth suggesting:

- **A service account.** `OP_SERVICE_ACCOUNT_TOKEN` in the environment makes `op` use it, with no desktop prompt. Access is granted per vault, with read, write and share permissions chosen when it is created and not changeable afterwards. It cannot be given a Personal, Private, Employee or default Shared vault, so the secrets automation needs have to live in a dedicated vault. It is rate limited per hour (1,000 reads on individual and Teams accounts, 10,000 on Business), and an `op read` by name costs three reads, one when given vault and item IDs. The token is itself a secret: it belongs in the user's shell environment, not in a repository or an agent's notes.
- **A credential made for automation.** A scoped, read-only API token for the service, kept in that dedicated vault, limits what a leaked value can do.
- **A wrapper in the repository** that resolves its own references and exposes the few operations the project needs. The agent calls the wrapper and never handles the token.

## 1Password SSH agent

- **Why it prompts.** An approval is given per key and, by default, per application including its subprocesses. Under the stricter setting it is per application and terminal session, and then every new tab, window or session asks again.
- **It can prompt per command even on the default.** Users report a dialog for every command an agent runs while set to "Once for each app". A likely cause, not confirmed by 1Password's documentation, is how harnesses start commands: each in a new session with no controlling terminal, sometimes under a terminal multiplexer or daemon, so 1Password may not tie the process to an application it has already approved. Do not tell the user their setting is wrong. Reduce the number of connections instead, which works whatever the cause.
- **How long it lasts.** Eight hours by default, counted from the approval and not from the last use. Locking 1Password does not end a timed approval; quitting it clears them all.
- **Background requests.** 1Password holds back prompts from applications that are not in the foreground and shows a dot on its icon instead. A command from an agent can therefore hang waiting for an approval the user has not noticed. If an SSH or Git command stalls with no output, say so and ask the user to look at 1Password.
- **Signing.** A commit or tag signed with a 1Password SSH key uses the same approval as SSH connections with that key. Under "Once for each app", one approval covers connections, signed commits and pushes alike.
- **Which keys.** `~/.config/1Password/ssh/agent.toml` chooses which keys the agent offers and in what order. It does not change how often approval is asked.

Worth suggesting, in Settings > Developer > SSH key approval frequency:

- **Ask for approval**: "Once for each app" (the default) in place of "Once for each app and terminal session" or "Every time". Changing it clears current approvals.
- **Approval lasts**: "Until 1Password locks", "8 hours", "24 hours" or "Until 1Password quits".
- The approval dialog also has an "Approve for all applications" checkbox.

Each of these trades a little security for fewer interruptions, which is why it is the user's choice. Connection multiplexing (see `ssh.md`) needs no setting changed and is always available.

## Other SSH agents and hardware keys

- **FIDO keys (`sk-ed25519`, `sk-ecdsa`)** want a touch for every signature, which means every new connection. Multiplexing is the only thing that reduces it.
- **`ssh-add -c`** makes the agent confirm each use of a key; the same applies.
- **Agent forwarding** does not change any of this: the prompt still appears on the user's machine.

## GPG

`gpg-agent` caches a passphrase for a time set by `default-cache-ttl` in `gpg-agent.conf`. In a shell with no terminal the pinentry may have nowhere to appear and the command hangs or fails. Sign several things in one process where the tool allows it, and if a signing command stalls, stop and tell the user.

## sudo

- An agent usually cannot answer a password prompt, so `sudo` either works without one or stalls. Test with `sudo -n true`: it exits non-zero at once when a password would be needed.
- The cached authentication is commonly tied to the terminal, so a new shell per command may ask every time. Put the privileged work in one invocation: `sudo sh -c '...'` or `sudo bash script.sh`.
- When a password is needed, give the user the one command to run themselves. Do not ask them to change `sudoers` on your behalf.

## Cloud and service logins

- **AWS.** `aws sso login` opens a browser. Run it at most once, and only when a call has failed with an expired-token error. After it, every `aws` command and SDK call in the same profile reuses the cached credentials.
- **Google Cloud.** `gcloud auth print-access-token` returns a token that lasts about an hour. Fetch it once per script. `gcloud auth login` is interactive and is the user's to run.
- **GitHub.** `gh api` handles auth itself and does not prompt once logged in. Batch for the round trips, not for the prompts; `gh api --paginate` and GraphQL cover most multi-call needs.
- **macOS Keychain, `secret-tool`, `pass`, `gopass`.** Each read can prompt for a password or a touch. Use `Api(token_cmd=[...])` or `secret(cmd=[...])` with the command that prints the value.
- **Environment variables and CI.** Already resolved, no prompt. Use `token_env="NAME"` so the value is still redacted from output.

## Across a long session

- **One long-lived shell.** Where the harness can keep a shell open, running the work inside it keeps one `op` authorization alive for its ten-minute idle window, and one terminal session for an SSH approval.
- **Keep what was fetched.** Responses saved to the scratch directory answer later questions without another call.

Never suggest writing a token to a file so that later turns can read it. A bearer token in a world-readable temp file, a shell history or a conversation log is a leak.
