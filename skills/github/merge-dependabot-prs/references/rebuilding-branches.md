# Rebuilding a Dependabot branch and moving-parts notes

Read this file when step 2 or step 4 sends a PR to the rebuild queue, when checking commit
authors for step 3's `recreate` flag, or when troubleshooting inventory edge cases.

## Rebuilding a branch

Nudge a branch only when Dependabot's automatic rebase isn't coming or isn't enough (step 4
says when), and only for the PR at the head of its ecosystem lane. Act directly; don't leave
the user a command to type. Who has committed to the branch decides what you send:

```bash
gh pr view <n> --json commits --jq '[.commits[].authors[] | {login, email}] | unique'
```

- **Only Dependabot:** comment `@dependabot rebase`. This isn't a git rebase: it runs the
  same refresh job as `recreate`, regenerating the update and lockfile against today's base
  and picking up any newer release, so age alone is no reason to recreate. Either comment
  can go unanswered; when `rebase` does, `recreate` usually works.
- **Dependabot plus automation** (a login or email ending in `[bot]`, or a workflow the user
  says commits to these branches): comment `@dependabot recreate`. Dependabot won't rebase a
  branch someone else has pushed to. Recreate discards the extra commits, which is fine:
  the workflow reruns on the rebuilt branch and redoes them, and its run will likely land
  in `action_required`.
- **A person as well:** send nothing. Their commit may be a fix the bump needed, and
  recreate would discard it. Name the PR and the authors and ask what to do.

```bash
gh pr comment <n> --body "@dependabot rebase"     # or recreate
```

`rebase` needs no confirmation. `recreate` needs none on a PR the plan flagged as having bot
commits (step 3): the user has already seen that line. On a PR the plan didn't flag, say
what the extra commits are and ask before sending it.

### Waiting and following up

Dependabot answers a comment within moments or not at all, so wait about two minutes for a
new head commit before following up:

```bash
old=$(gh pr view <n> --json headRefOid --jq .headRefOid)    # before the nudge
for i in $(seq 6); do
  [ "$(gh pr view <n> --json headRefOid --jq .headRefOid)" != "$old" ] && break
  sleep 20
done
```

If Dependabot answers a `rebase` by saying the branch was edited, or nothing happens within
two minutes, recheck the authors: all bots means follow up with `recreate`, otherwise ask.
If a `recreate` also goes unanswered, Dependabot won't rebuild that PR this run: set it
aside for step 5. Once a new commit arrives, watch CI:

```bash
gh pr checks <n> --watch
```

With several lanes in flight, nudge every lane's head first, then watch their CI runs in
turn.

Silence is rarely about one PR. An outage or a stalled update job mutes Dependabot for the
whole repository, so once two PRs in a row — or every lane head nudged together — go
unanswered by `recreate`, stop nudging and send the rest of the rebuild queue to step 5
instead of spending four minutes on each. A reply that reports an error with the update
itself ("Dependabot can't resolve your dependency files") is an answer, not silence: the
same update will likely fail for you too, so report that PR with Dependabot's message.

Never rebase a Dependabot branch by hand (that creates the "someone else pushed" state that
stops Dependabot's own rebases), and never close a Dependabot PR unless asked (closing tells
Dependabot to stop offering that update).

## Notes on the moving parts

- **Author filter:** Dependabot PRs are authored by `app/dependabot`. Pass `--author` to
  `scripts/dependabot_prs.py` for the legacy `dependabot-preview` or a mirror bot.
- **Pre-1.0 versions:** `0.5.6 → 0.6.0` is a minor by the letter of semver, but pre-1.0
  projects routinely break in that slot. The script flags these; carry the flag into the
  report.
- **Release notes come from the PR body:** the inventory ignores collapsed `<details>`
  blocks; `--notes` is built on them. Some ecosystems never get notes (`@types/*`) and some
  upstreams only link a blog post, so empty notes mean "look upstream", not "nothing
  changed".
- **Grouped updates** are classified by their worst member. The PR is atomic, so its risk is
  the maximum risk in it.
- **`mergeStateStatus` needs the `repo` token scope:** without it the script retries without
  that field and says so, and protection failures surface only at merge time.
- **Mergeability is computed lazily:** a fresh PR can report `UNKNOWN`; re-run the script.
- **Commit data comes from a separate GraphQL query:** don't add `commits` to the script's
  `gh pr list` query (GitHub rejects it above ~48 PRs). If a PR's commits can't be fetched,
  the script falls back to the body, is likelier to come out `unknown`, and notes it.
