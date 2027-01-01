# Implementation agent prompt template

Every agent starts cold. It cannot see the orchestrator's conversation, the user's answers,
or what other agents are doing, so the brief has to carry all of it. Fill in the
placeholders, cut sections that don't apply (no deploy, no parallel agents), and keep the
rest. Where you put the shared sections (bd cheat-sheet, setup, gates, git/push rules, hard
stop, report format) into a session worker's system prompt or a shared brief file that every
agent reads first, keep the per-agent prompt to what is particular to its beads (task,
selected memories, binding decisions, owned boundaries, workspace base, hand-off targets).
A prompt that relies on "as discussed" produces an agent that guesses.

The sections below are in the order the agent needs them.

---

## 1. Task

> You are implementing bead(s) `<id>` [then `<id>`, `<id>` in that order] in `<repo path>`.
> `<one or two sentences on what they achieve and why>`.

## 2. Load context before touching code

Do not tell the agent to run `bd prime`. Its output runs to 20k tokens or more (22k measured,
with 37 memories), mostly workflow rules every agent gets the same and memories about areas
this agent will never touch, and it then sits in the agent's context for every request it
makes. Give the agent the parts that apply instead: the cheat-sheet below, verbatim, and the
memories you selected (Phase 3).

> 1. Read `AGENTS.md` (and any harness rules file present, such as `CLAUDE.md` or `GEMINI.md`) at the repo root and follow them.
> 2. `bd show <id>` for each bead you own, and for the decision beads `<ids>`. Read the notes
>    and the comments; they hold decisions and hand-offs from earlier work.
> 3. `bd update <id> --claim` for each bead as you start it, not all at once.
>
> **bd, in brief.** `bd show <id>` reads a bead; `bd comment <id> "<text>"` adds a note to
> it, as a comment. Never write to the notes field: `bd note` and `--append-notes` rewrite
> it, which blocks syncing when another machine did the same, and `bd update --notes`
> replaces it and destroys the hand-off history on the bead. `bd close <id> --reason "<what shipped, commits>"` closes;
> `bd create "<title>" --deps discovered-from:<id>` files a follow-up; `bd remember` is only
> for facts every future session needs. `bd memories <keyword>` searches the project's saved
> memories, and returns only the matches.
>
> **Memories that apply to this work.** The orchestrator chose these from the project's
> memories for your beads. They are verbatim; treat them as rules.
> `<each selected memory: its key, then its text>`
>
> You were not given every memory. When you meet a tool, path or behaviour you were not
> briefed on and it might have a trap, run `bd memories <keyword>` before guessing.

## 3. Binding decisions

List every decision that governs this work, with the bead it is recorded on, so the agent
does not re-open it:

> These are decided. Do not revisit them; if one turns out unworkable, stop and report
> rather than choosing differently.
> - `<decision>` (recorded on `<bead>`, decided by `<user>` on `<date>`)
> - `<decision>` (orchestrator's recommendation, not yet confirmed by the user — flag if you
>   find a reason it is wrong)

## 4. Boundaries

> Other agents are working concurrently. Stay out of their areas:
> - `<agent/bead>` owns `<paths or area>` (e.g. the auth package, database migrations, the lockfile)
>
> If you find you need to change something in those areas, stop and report instead.
>
> Do not fan out into your own checkout. If you delegate to sub-agents, give each its own
> worktree, or run them one at a time. Parallel writers in one working tree leave a
> half-written shared state when anything interrupts them.
>
> Prefer doing the work yourself to delegating it. When you do spawn a sub-agent, set its
> model explicitly to the cheapest tier that can do its job (a small, fast model for
> searching and reading); left unset, it inherits yours and costs what you cost.
>
> **You have a budget of about `<budget, e.g. 50>` tool uses.** Everything you read stays
> in your context and is re-sent on every request, so a long run costs far more than two
> short ones. Keep count. When you reach the budget, stop where you are, even mid-bead:
> commit what passes the gates, commit anything unfinished as a local `wip:` commit (never
> pushed) so the next agent can take it from another worktree, append a checkpoint note to
> the bead (what is committed, which commit is the wip, the next step, the worktree path
> and branch), and report. A fresh
> agent continues from your note. Don't start another bead past about half the budget.
>
> Keep what you read small: read the part of a file you need rather than all of it, run
> gates and tests with quiet output and read only the failures, and don't re-read a file
> or screenshot you have already seen.

## 5. Workspace setup (parallel agents in worktrees)

> You are in an isolated git worktree. It may have been created from unpushed local commits,
> so first:
>
> ```bash
> git fetch origin && git reset --hard origin/main
> <fresh dependency install, e.g. npm ci>
> ```

Use the remote base only when it is current. When local `main` is ahead of the remote and
the agent is in a harness worktree, it runs `git merge --ff-only main` in place of the
reset (a permission classifier may refuse `git reset --hard main`). Otherwise, with no
remote or with unpushed work on `main`, have the agent create its worktree from local
`main` instead:

> ```bash
> git -C <repo> worktree add ../<repo>-wt/<name> -b <branch> main
> cd ../<repo>-wt/<name>
> <give the dev environment a unique, uncommitted name, e.g. printf 'name: <project>-<name>\n' > .ddev/config.local.yaml>
> <fresh dependency install and site/app setup>
> ```
>
> Never run commands that modify the main checkout; another agent may be working there.
> If the beads live in another repo, run bd as `BEADS_DIR=<beads repo>/.beads bd ...`.
> Before reporting, rebase onto `main` if it moved, rerun the gates, and stop your dev
> environment.

Every prompt, isolated or not, carries this hard stop:

> If the harness refuses a git command (a worktree guard, a hook, a permission classifier),
> stop and report the refusal text verbatim under Flags. Do not wrap git in a script, alias
> it, or route around the refusal in any other way. A workaround reads as a bypass and locks
> you out of bd and file reads as well.

Where the probe found a command-rewriting hook or a worktree guard, add:

> Send one short, plain command per tool call, and one shell call per response: no `&&`
> chains, `cd`, globs, loops, variables, heredocs or `$(...)`. Write files with the edit
> tools, not the shell. A guard or classifier may refuse anything else.

## 6. Quality gates and commits

> - Before every commit run `<the repo's gates, e.g. npm run lint && npm run typecheck && npm test>`.
>   Don't commit on a red gate.
> - Commit atomically, one logical change per commit, as Conventional Commits. Commit each
>   verified piece as soon as it passes; don't hold a large uncommitted change. Sessions can
>   be cut off without warning, and committed work survives them.
> - After each commit, append a one-line checkpoint note to the bead: the hash, what it
>   covers, and the next step. If you are cut off, that note is what the next agent starts
>   from; nobody will be able to ask you.
> - `<user's attribution rule, e.g. "Never add Co-Authored-By or any AI attribution.">`
> - If commit signing fails or hangs, `<user's rule, e.g. "commit unsigned with
>   git -c commit.gpgsign=false commit and list those commits in your report">`.
> - Never rewrite pushed history. If you had to rewrite any history, say so at the top of
>   your report.

## 7. Push and deploy (only if the user authorised it)

Include this section only when the user said pushing or deploying is fine. Otherwise:
"Do not push. Report the branch and commits."

> - Push each finished bead on its own, after its commits pass the gates, rather than
>   batching beads into one push. A small deploy pins to one bead and reverts cleanly.
> - Push to `<branch>`. Follow CI to the end; a push is not done until CI is green. Watch the
>   **newest** run on `<branch>` (`gh run list --branch <branch> --limit 1`, then `gh run
>   watch <id>`), not only the run for your sha. Other lanes push to the same branch, and
>   the CI concurrency group cancels a queued run when the next push arrives; the newer run
>   carries both commits. A cancelled run superseded by a later green run that contains your
>   commit is normal, not a failure. A cancelled run with no later green run is a failure.
> - Before pushing, check whether another lane's deploy is still rolling (the newest run on
>   `<branch>` is in progress). If it is, hold your push until that run finishes, so you
>   don't cancel a deploy under it.
> - After the deploy, verify the live system with what you can check: `<health URL, a curl
>   against an endpoint, logs>`. Say what you could not check.
> - If a deploy doesn't recover, revert immediately (`git revert`, push), confirm health, and
>   report.

State preconditions for risky pushes explicitly, with the fallback:

> Precondition: `<e.g. the permission gate must not reach main before <user> holds the admin
> role in production>`. If you cannot confirm it, push to a branch `<name>` instead and report.

## 8. Hand-offs and follow-ups

> - Leave a hand-off note on the **next** bead(s) `<ids>` with what they need from you:
>   exact function names, file paths, invariants, anything surprising.
>   Example: `bd comment <next> "can(user, action) lives in packages/shared/src/roles/permissions.ts; it is pure and must stay free of DB imports so the client bundle can use it."`
> - File anything out of scope as a new bead (`bd create ... --deps discovered-from:<id>`)
>   rather than doing it. To put a bead under an epic, add `parent-child:<epic>` to `--deps`;
>   never use `--parent`, whose numbered ids collide with ones made on another machine.
> - Use `bd remember` only for facts every future session needs (a convention, a trap), not
>   for progress.
> - Close each bead when its acceptance criteria are met: `bd close <id> --reason "<what shipped, commits>"`.
>   If a criterion is unmet, leave it open with a note saying which. The exception is a
>   check you cannot do on this host (a visual or browser check with no browser here): close
>   the bead and file `bd create "Laptop review: <what to look at and where>" --deps
>   discovered-from:<id>`, so the user picks it up where they can see it.

## 9. Report

> When done, reply with the report in this format: `<paste the format from agent-report.md>`.

---

## Example (condensed)

> You are implementing `app-41` then `app-42` in `~/work/app`. Together they move permission
> checks into a shared package so the portal and the site runtime use one catalog.
>
> Load context: read AGENTS.md; `bd show app-41 app-42 app-38` (app-38 holds the
> decisions). Claim each bead as you start it. [bd cheat-sheet as above.] Memories that
> apply: `migrations-number-collision` (take the next migration number from main, never from
> your worktree), `npm-ci-not-install` (use `npm ci`; `npm install` rewrites the lockfile).
>
> Decided (app-38, by hw, 2026-09-26): roles are defined in code; the DB stores the role ID
> as plain text with no foreign key. Don't reintroduce the roles table.
>
> Another agent owns `apps/portal/src/routes/` — stay out. You own `packages/shared` and
> `packages/db`, including the only migration this session.
>
> Worktree: `git fetch origin && git reset --hard origin/main && npm ci` first.
>
> Gates before each commit: `npm run check && npm test`. Conventional Commits, no AI
> attribution. If signing fails, commit unsigned and list those commits.
>
> Push to main is authorised. Watch CI to green; then `curl -fsS https://app.example/health`.
> If the deploy doesn't recover, revert and report.
>
> Leave a hand-off on `app-43` with the exported names and paths. File follow-ups as beads.
> Close each bead with a reason. Report in the format below.
