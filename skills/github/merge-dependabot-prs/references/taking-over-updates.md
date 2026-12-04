# Taking over updates Dependabot won't rebuild

Some PRs need rebuilding that Dependabot won't do in reasonable time. Either it has gone
quiet (neither `rebase` nor `recreate` brought a new commit), or a lane of PRs sharing a
lockfile keeps conflicting, each merge sending the rest back for another rebuild. Instead of
waiting, replay the same updates on a fresh branch and open one PR for all of them, or a few
split by part of the codebase. One CI run then clears what would otherwise take a rebuild
and a run per update.

SKILL.md (step 5) says when to start, which PRs go in and how to group them. This file
covers building the branch, opening the PR and seeing it through CI.

## 1. Branch from the current base

The batch has settled, so the remote base is final for this run. Fetch it and branch in a
temporary worktree. That gets the latest base without pulling into, switching or touching
the user's checkout:

```bash
git fetch origin
branch="deps/batch-$(date +%F)"            # add -mobile, -web, ... when splitting
wt=$(mktemp -d)
git worktree add -b "$branch" "$wt" "origin/$BASE"
cd "$wt"
```

Keep the branch out of `dependabot/`, which is Dependabot's namespace. With no local clone
of the repository, clone one into a temporary directory instead
(`gh repo clone OWNER/REPO "$tmp"`) and work there.

## 2. One commit per update

Replay the PRs in ascending number, one commit each (a grouped Dependabot PR is one commit
for the group). The aim is the change Dependabot proposed: the same packages, the same
target versions and the same range style in the manifest. The project's own package manager
writes every lockfile, so nobody merges one by hand.

Start from Dependabot's own commit:

```bash
pr_branch=$(gh pr view <n> --json headRefName --jq .headRefName)
git fetch origin "$pr_branch"
sha=$(git rev-parse "origin/$pr_branch")
git cherry-pick --no-commit "$sha"
```

- **Applies cleanly.** For workflow files and Dockerfiles this is the whole update. For
  anything with a lockfile, still run the package manager's lock step (table below). A
  lockfile that merged cleanly as text can still disagree with its manifest.
- **Conflicts in the lockfile only.** Take the base's lockfile (`git checkout --ours --
  <lockfile>`), then regenerate it with the lock step.
- **Conflicts in the manifest.** The base changed the same lines. Keep the base's version
  of the file and apply only Dependabot's version change to the dependency's line, then run
  the lock step.

Lock steps that touch only what the update needs, as examples. Use the equivalent for the
ecosystem in front of you:

| Ecosystem | Lock step |
|---|---|
| npm | `npm install --package-lock-only` after a manifest change; `npm update <pkg> --package-lock-only` when only the lockfile moves |
| Yarn / pnpm | `yarn up -R <pkg>` / `pnpm update <pkg> --lockfile-only` |
| Composer | `composer update <vendor/pkg> --with-dependencies` |
| uv | `uv lock --upgrade-package <pkg>==<version>` |
| Go | `go get <module>@<version> && go mod tidy` |

Never run a broad update (`npm update`, `composer update` with no package) to get there.
It pulls in versions nobody proposed, and the PR stops being the Dependabot updates.

Use the toolchain version the repository pins (`packageManager`, `engines`, `.nvmrc`,
`.tool-versions`, the version CI installs). Then read the lockfile diff: it should touch the
updated package and its own dependencies. A diff that rewrites the file (a new
`lockfileVersion`, reordering, hashes changing everywhere) means the wrong tool version.
Fix the tool; don't push the churn. If the toolchain isn't available and can't be run in a
container, leave those PRs for another pass and say why.

Check the version now locked: Dependabot's, or a newer one in the same range, which is what
a Dependabot rebuild would have picked up too. Never a version past the filters, such as a
new major. Then commit with Dependabot's message, as yourself:

```bash
git commit --reuse-message="$sha" --reset-author
```

Keeping the message keeps the history reading like the rest of the dependency bumps, and
its `updated-dependencies` trailer still records what changed.

When the project's build and tests run locally in a minute or two, run them once after the
last commit: a failure caught here saves a CI round trip. Otherwise CI does it.

## 3. Open the PR

```bash
git push -u origin "$branch"
gh pr create --base "$BASE" --head "$branch" --title "<title>" --body-file <file>
```

Title it as the repository titles dependency PRs, for example
`chore(deps): bump 6 npm and composer dependencies`. The body says why it exists and what
it replaces, one line per update:

```markdown
Dependabot didn't respond to `@dependabot rebase` or `@dependabot recreate` on these PRs,
so this branch replays their updates against the current `main`, one commit each.
(Or: these PRs kept conflicting over `package-lock.json` as each one merged, so this branch
applies them together instead of rebuilding each in turn.)

- Supersedes #36: lodash 4.17.20 → 4.17.21
- Supersedes #37: vite 5.4.2 → 5.4.8
- Supersedes #41: actions/setup-node 4.0.2 → 4.1.0
```

Add the `dependencies` label if the repository has one. Then comment once on each replaced
PR, so nobody merges it alongside:

```bash
gh pr comment <n> --body "Included in #<combined>, which applies this update together with the others Dependabot couldn't rebuild in time. Dependabot will close this once that merges."
```

No confirmation is needed for the branch, the PR or the comments. They carry updates the
user already asked to merge, and nothing lands until CI passes.

## 4. See it through CI

```bash
gh pr checks <combined> --watch
```

Green: merge it with the batch's merge method (`gh pr merge <combined> --rebase
--delete-branch` by default). A rebase merge lands each update as its own commit. Under
`--squash` they become one commit, which the title and body then have to describe. When
there are several takeover PRs, CI runs on all of them at once, but merge them one at a
time. They share no lockfile, so a PR the previous merge left behind still merges as it is,
unless one of the reasons in SKILL.md step 2 for a branch behind the base applies.

The PR is yours, not Dependabot's, and some repositories treat the two differently. A
review that a workflow grants Dependabot PRs automatically may not come for yours, and
Dependabot PRs run with Dependabot secrets rather than Actions secrets. If protection wants
a review, report it with the PR link; never self-approve or reach for `--admin` unasked.

Red: read the failing job's log (`gh run view <run-id> --log-failed`). It usually names the
package, the API that changed, or the file that stopped compiling. Then:

- **The log points at an update.** Fix it on this branch with a commit of its own, as
  [fixing-failing-prs.md](fixing-failing-prs.md) describes: reproduce if you can, make the
  smallest change, plain push. No need to ask first. The branch is yours, and the updates
  were already cleared to merge. The exception is a large fix (a migration across many
  files, a behaviour change someone has to decide on): stop and describe it.
- **The base is already red with the same failure.** It isn't this PR's to fix. Say so, and
  leave the PR open.
- **Flaky or infrastructure.** `gh run rerun <run-id> --failed`.
- **You can't tell which update broke it.** This is rare; don't guess-fix. Revert the most
  likely update's commit on the branch (`git revert <commit>`, a new commit, no history
  rewrite) and push. If the run goes green, that update leaves the batch and goes back to
  "Needs another pass" with the error. If several are suspect and the PR spans separate
  parts of the codebase, splitting it by part narrows the search for the price of one more
  CI run.

Never force-push or rebase the branch once the PR is open; revert instead. After two failed
attempts at the same failure, stop, leave the PR open with your commits, and report what
you tried.

## 5. Afterwards

Remove the worktree (`cd - && git worktree remove "$wt"`). Leave the replaced Dependabot
PRs open: Dependabot closes each once it sees the update on the base, on its next run.
Closing them by hand does no harm once the combined PR has merged, but only on a yes; offer
it in the report. If one is still open on a later run, its update is already on the base, so
don't merge it.

If Dependabot answers late and rebuilds a PR that is already in the combined PR, ignore the
rebuild. Never merge the same update twice.
