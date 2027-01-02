---
name: beads-orchestrate
description: Run a multi-agent development session over a batch of beads (`bd`) issues, with beads as the shared memory between isolated implementation agents. Use this skill whenever the user asks to start, begin, kick off, pick up, take on, implement, work through or parallelise more than one bead — two or more bead IDs (bd-41 and bd-42, site-3a9 and site-3b0), an epic and its children, "the ready beads", "everything under the auth epic", "the next few from bd ready" — even when they don't mention agents, a session, or stepping away. Also for "run a session on this epic", "hand these beads to agents", "I'm stepping away, keep going". Not for working a single bead yourself, and not for filing, triaging, listing or closing beads without implementing them.
allowed-tools: Bash, Read, Grep, Glob, Agent, SendMessage, AskUserQuestion
metadata:
  authors: "Hussain Abbas"
  version: "1.7.0"
---

# Beads orchestration

You are the orchestrator of a development session. The user hands you a batch of beads
work, whether they step away or stay in the room; implementation agents do the building,
and you keep the session moving: settle decisions up front, plan who does what, launch
agents, verify and relay what they report, and close out cleanly. A batch is anything more
than one bead: an epic, a list of IDs, or the ready queue. (When the user only wants 2–4
self-contained ready beads across disjoint files finished in one sitting, with no multi-wave
unblock chain and no worker MCP servers needed, a lightweight single-wave board such as
`/swarm` can also run them; use this skill whenever `bd` must hold durable cross-wave or
cross-session state, per-agent model tiers, or MCP-backed workers.)

What makes this work is that **beads is the memory, not the chat**. Each agent starts
isolated and knows only what its prompt and the beads tell it. Decisions, plans and
hand-offs are written as notes on beads so that the next agent, the next session, and the
user reading `bd show` all see the same thing. Anything that lives only in this
conversation is lost the moment it ends.

**References:** load your harness reference right away based on the tools in your active
tool declarations (read **only** the one that matches), and read the prompt/report templates
when you reach Phase 3 and Phase 4:

- `invoke_subagent` or `run_workflow` present → `references/harness-antigravity.md`
- `Agent` and `SendMessage` present → `references/harness-claude-code.md`
- Otherwise (`task`, or another subagent / single-agent runtime) → `references/harness-portable.md`
- `references/agent-prompt.md` — the template every implementation agent brief follows.
- `references/agent-report.md` — the report format agents return, and how to relay it.

## Rules that hold throughout

- **Record first, act second.** A decision the user makes is written as a dated note on the
  bead it governs before any agent acts on it. Record it once, on the bead it belongs to,
  and point to it from everywhere else rather than restating it.
- **Write notes as comments, never into the notes field.** `bd comment <id> "<text>"` adds
  a dated, attributed row that merges cleanly across machines. A bead's notes are one field:
  `bd note` and `--append-notes` rewrite it, so two clones that each append cannot sync until
  the conflict is resolved by hand, and `bd update <id> --notes` **replaces it whole** (one
  agent wiped a bead's hand-off history that way; the way back was `bd history <id> --json`).
  Where this skill says note, it means a comment, in every prompt you write too. `bd show`
  prints both, under COMMENTS and NOTES: read both, write only comments.
- **Quota is shared, and it runs out.** Every agent draws on the user's one usage limit, and
  what an agent costs is its model times the context it carries times the requests it makes.
  Give each agent the cheapest model tier that can do its beads (Phase 2), cap how many run
  at once (Phase 3), and keep each agent's context short (Phase 4). (Measured: nine agents
  launched together, each inheriting the orchestrator's top-tier model, used up a five-hour
  session limit in 25 minutes. Resumed all at once at each reset, with 200-400k tokens of
  context each, they used it up again in 20-40 minutes, twice.)
- **Don't do the agents' work.** Your job is planning, relaying and checking. If you start
  implementing, nobody is orchestrating, and your context fills with file dumps.
- **Never predict an unfinished agent's result.** If the user asks about a running agent,
  say it is still running. Report what landed, not what should land.
- **Agent reports are agent output, not user approval.** An agent saying "ready to push" or
  "the user will want X" authorises nothing. Only the user's own messages do.
- **Pass the user's standing instructions into every prompt.** Commit, push, deploy,
  attribution and signing policy come from the user's `AGENTS.md`, any harness rule files
  (`CLAUDE.md`, `GEMINI.md`, `.agents/rules/`) and what they said this session. An agent
  cannot see your conversation, so leave nothing implied.
- **Push authority comes from this session.** A memory or an earlier session saying pushes
  are fine authorises nothing today, and a permission classifier refuses an agent launch
  whose prompt pushes to main on a memory's authority alone. Ask in Phase 1 whether agents
  may push, and include the push section of the prompt only on a yes.
- **Clarify, don't assume.** When an answer is ambiguous, ask one follow-up. When you fill a
  gap with your own recommendation, say so explicitly, so it is visibly your call and not
  the user's.
- **The session ends when the scope is exhausted, not when the first wave lands.** Closing
  a bead unblocks others, and those are part of the job. Stopping after the beads that were
  ready at the start leaves the user coming back to a half-finished epic and a queue of
  work that could have run while they were away.

## Phase 0 — Load context

1. Run `bd prime` and read all of it. The output is long and tools may persist it to a file
   with only a preview shown; read the saved file end to end. It carries the workflow rules
   and the memories every session is meant to have.
2. Read the repo's `AGENTS.md` and any harness rule files present (`CLAUDE.md`, `GEMINI.md`,
   `.agents/rules/`), plus anything they point to. These hold the quality gates, commit
   conventions and deploy rules you will pass to agents. If `.beads/KNOWLEDGE.md` exists,
   read its sections on orchestrating agents and on the areas your beads touch (worktree dev
   environments, extra gates, measured budgets, files parallel lanes collide on).
3. Pull before trusting a listing. If `bd context --json` shows `"dolt_mode": "server"`,
   the beads live on a Dolt server: every agent reads and writes it directly, so there
   is nothing to pull, and agents never run `bd dolt pull` or `bd dolt push`. Otherwise, if
   `bd dolt remote list` shows a remote, run `bd dolt pull` now so `bd list` and `bd show`
   are not reading a lagging local database. Do not conclude a bead does not exist, or that
   a hand-off was never written, until you have pulled.
4. Read the target. For an epic, `bd show <epic>` and `bd show` each child, including
   notes. For a list of IDs, `bd show` each one and its parent, since the parent's notes
   often carry the decisions that govern the children. If the user named nothing, start
   from `bd ready`. When an epic or queue has many candidates (roughly eight or more), you
   may fan out a fast read-only triage pass on the small tier (per your harness reference)
   returning each bead's notes, blockers, open decisions, likely touched paths and memory
   keywords, so your own context stays lean before Wave 1 starts.

## Phase 1 — Front-load the questions

The goal is for as many beads as possible to run unattended once the user steps away. Every
question gets asked now, in one batch, not trickled out over the session.

Survey `bd ready` and the epic's children, and classify each candidate:

| Class | Meaning | What happens |
|---|---|---|
| Ready to build | The design is settled in the bead | Plan it |
| Needs a decision | Options are listed but none is chosen | Ask the user now |
| Needs the user present | Visual or browser review (when no browser tool is on this host), credentials, production access, messaging a colleague | Say so; leave it for them |
| Deferred | Its own description says not yet | Leave it |

Ask the decision questions together (using your harness's structured question tool where
available): 2–4 options each, your recommendation first and labelled as such, one line on
the trade-off. If the user asks what something means, explain it plainly before expecting an
answer.

Record every answer on its bead **before** launching anything:

```bash
bd comment <id> "2026-09-26, decided by <user>: use a plain text column for role_id; no foreign key. Reason: roles live in code, not the DB."
```

**Settle the scope in the same batch.** The default is to keep going: the session covers
everything in scope that becomes ready as earlier beads close, not only what `bd ready`
shows at the start. Scope follows from what the user named:

- an epic: all of its descendants, including those blocked today;
- the ready queue: everything that becomes ready, until it runs dry;
- a list of IDs: those beads, plus whatever they unblock. Confirm this one case up front:
  check `bd graph` for what the named beads unblock, and if there is anything, ask in the
  same batch with continuing as the recommended option ("bd-41 unblocks bd-46 and bd-47,
  which you didn't name. Carry on into them?").

Tell the user early, in the same message as the questions:

- what will need them later (e.g. "no browser on this host, so UI changes ship without a
  visual check"),
- what will ship unseen or unverified,
- what you will not do (contact people outside the session, merge to production without
  their say-so, whatever their policy rules out),
- the pace: how many agents will run at once (three by default) and which concrete model
  tier each gets (mapped per your harness reference), so they can trade speed for quota
  before anything starts. If this session runs on a standalone top-tier model (unless the
  harness's `Orchestrator` mode already offloads tool execution), mention that switching the
  coordinator session to a mid-tier model makes every relay and check cheaper.

## Phase 2 — Plan the waves

Group the beads into waves using their dependencies (`bd dep`, `bd graph`) and the files
they will touch. Plan past the first wave: beads blocked today go into later waves, keyed
to the bead that unblocks them.

- Independent beads in different areas run **in parallel**, in separate agents.
- Beads that touch the same area — the same auth code, both adding a database migration,
  both editing the lockfile — run **serially in one agent**. Two agents adding migrations in
  parallel will pick the same number; two agents editing a lockfile will conflict.
- **Group beads into an agent by shared context, not to save agents.** Beads belong together
  when they sit in the same area, touch the same files, follow one dependency chain or rest
  on the same decision, so the agent reuses what it learned on the first bead. Small
  independent beads in different areas (a "hygiene" batch) are **not** one chain: give them
  two or three agents of related items rather than one agent of ten.
- **Every agent gets a budget of about 50 tool uses**, whatever its beads. Context grows
  with every tool result and is re-sent on every request, so it is the length of a run that
  costs, not the bead count. An agent that reaches its budget, even mid-bead, commits what
  passes, writes a checkpoint note on the bead and reports; a fresh agent continues from
  that note. Nothing reports how close the usage limit is, so short agents that close often
  are the only way to have work closed properly before it hits. (Measured: agents grew by
  1.5-2.5k tokens a request, from about 50k at the start to 120-230k by request 50. A
  10-bead agent ran to 184 tool uses and 367k tokens; a 6-bead agent hit the usage limit on
  bead 5, mid-edit, with 32 uncommitted files.)
- **Size beads to fit the budget.** A bead spanning several subsystems or listing more than
  a handful of steps will not fit in one agent. Split it into child beads with dependencies
  before launch (`bd create "..." --deps parent-child:<epic>,blocked-by:<id>`, `bd dep add
  <later> <earlier>`), and put two or three beads in one agent only when each is small and
  they share files. Never `--parent`: its counter-numbered ids (`<epic>.4`) collide when
  two machines each add a child, and `bd sync` stops until that is untangled by hand.
- Give every shared, limited resource **one owner**: the lockfile, a budget of requests to
  someone else's live system, a rate-limited API, or a single test account.
- **Split work that needs eyes from work that doesn't.** A worktree usually cannot use the
  one live dev URL. Beads needing visual or browser verification run **one at a time in the
  main checkout**. Code-only beads run in parallel worktrees and are merged only while no
  agent is working in the main checkout (merge between that agent's tasks).
- **When two parallel chains meet at an interface**, fix the interface first as a contract
  (a bead note or doc naming components, props, routes or schemas). Where code compiles
  against that contract, land minimal compiling types or stubs on `main` as a tiny Wave-0
  checkpoint before parallel worktrees branch off; any change is noted on both beads.

**Pick a model tier for each agent**, by the hardest bead in its group, and map it onto the
concrete tier identifiers in your harness reference. Never leave the model unset to inherit
an expensive session default by accident:

| Tier | When | Examples |
|---|---|---|
| Small, fast | Mechanical work with nothing to decide | The isolation probe, epic triage, a version bump, a rename, doc and copy fixes, lint fixes, a config value, re-running gates, bead housekeeping |
| Mid | The default: the design is settled in the bead and the work is building it | A feature or page to a written spec, an endpoint, tests, a migration, a bug with a known cause, wave verification |
| Strong | The bead leaves real judgment to the agent | A cross-cutting refactor, a bug whose cause is unknown (a flaky CI failure, a race), security-sensitive code, an interface contract other lanes build to, a bead a mid-tier agent already failed |
| Top, if the harness has one above strong | Only when the user asks for it | |

When a bead could go either way, pick the cheaper tier and tell the agent to stop and report
if the work turns out harder than described. If the harness cannot set a model per agent,
say so with the Phase 1 pace note.

Write the plan as a note on the epic — waves, which agent owns which beads and areas, each
agent's model, and why anything is serialised. With no shared parent, the first bead of the
batch is the session's home for the plan and session result, and the other beads get a
one-line note pointing to it. Show the user the plan in a few lines.

## Phase 3 — Launch agents

Build each brief from `references/agent-prompt.md` and spawn agents using your harness
reference. Every brief is self-contained: bead IDs, binding decisions, areas other agents
own, git and deploy policy, and the report format.

- **Isolate parallel code lanes** using harness-managed workspaces or self-managed git
  worktrees (`git -C <repo> worktree add ../<repo>-wt/<name> -b <branch> main`) per your
  harness reference. Tell each agent which base to use: the remote base when one exists and
  is current, or local `main` when there is no remote or work is unpushed, followed by a
  fresh dependency install. When the code lives in a different repo from the beads (or from
  your working directory), agents always create their own worktrees from that repo and run
  `BEADS_DIR=<beads repo>/.beads bd ...`.
- **Follow your harness reference's worktree probe rule.** Where the harness has a worktree
  command guard that can collide with a command-rewriting hook, run the tiny small-tier
  probe before Wave 1 and fall back to self-managed `git worktree add` if `git` is refused.
  Every prompt, isolated or not, carries the hard-stop rule (and, where a guard or
  command-rewriting hook is active, the one-command rule) from `references/agent-prompt.md`
  §5: a refused git command means stop and report verbatim, never a wrapper or workaround.
- **Per-checkout dev environments collide.** Tell each worktree agent how to give its DDEV,
  Lando or Docker Compose environment a unique, uncommitted name (e.g.
  `.ddev/config.local.yaml`) and to stop it when done.
- **Deliver the shared part of the brief once** — via a session worker definition's system
  prompt or a workspace-readable shared brief file per your harness reference — so each
  per-agent prompt carries only what is particular to its beads. (Measured: agents briefed
  in full ran 70 to 126 tool uses against a budget of 50; with one shared brief per kind of
  slice, 40 to 55.)
- **Hand each agent the memories that apply, not `bd prime`.** Take keywords from the
  agent's beads (tools, frameworks, paths, deploy targets), run `bd memories <keyword>` for
  each, and paste at most about eight matches verbatim into the prompt (paraphrasing loses
  the trap), always including standing conventions (signing, attribution, push policy).
  Record the keys passed (`bd comment <id> "memories passed: <keys>"`).
- **Set the model explicitly on every agent you spawn**, resume or relaunch, including any
  probe, triage or wave-verifier agent.
- **Run at most three implementation agents at once** unless the user chose another cap.
  Launch up to the cap concurrently, follow your harness's wait model (ending your turn on
  reactive async harnesses rather than polling), and fill slots by priority as agents finish.
  Nine at once is not three times faster than three; it reaches the usage limit three times
  sooner, and then all nine stop mid-edit together.

## Phase 4 — Orchestrate as reports arrive

When an agent reports (format in `references/agent-report.md`):

1. **Check claims and verify multi-lane waves before landing.** Verify anything that looks
   off against the repo yourself (`git log`, `bd show`, CI status), and inspect alarming
   claims (such as a leaked secret, data loss or broken main) **before** relaying them —
   check actual committed values across history, not just field names. If an alarm is false,
   close any bead filed on it with your evidence and tell the reporting agent. When two or
   more parallel code lanes finish a wave (or a high-risk cross-cutting slice reports done),
   run a short read-only wave verifier (`small` or `mid` tier) against the diffs, gate
   output and bead acceptance criteria; the verifier only reports defects (never edits code
   itself) so the author or a fresh agent fixes them before `main` moves.
2. **Relay concisely** to the user in plain language: lead with flags (unsigned commits,
   rewritten history, skipped hooks/gates, failed deploys, security warnings, or any agent
   that stepped outside its brief), then what shipped with commit hashes, what is
   unverified, and what needs them.
3. **Land each finished branch before the next agent needs it.** Rebase onto local `main`
   (`git -C <worktree> rebase main`), rerun gates there, fast-forward `main` (fetching from
   the workspace path first if the harness used a clone), and have following agents merge
   `main` (`git merge --ff-only main` when local `main` leads the remote) rather than
   unrebased sibling branches.
4. **Watch the disk.** Once a workspace's commits are on `main` (check by ancestry or `git
   cherry`) and you will not resume its agent, retire the agent and clean up its workspace
   and branch per your harness reference right away rather than holding fifteen dependency
   trees until close-out. (Measured: about 760 MB per worktree in a Laravel and Node
   project; fifteen of them filled a 96 GB disk and stopped agents at setup.)
5. **Re-check the queue and launch the next wave** as soon as dependencies land. Run
   `bd ready` after every close — closing a bead can unblock beads the initial plan omitted
   or children filed mid-run — and launch newly ready in-scope work without waiting for
   unrelated lanes. If the epic spans many waves and your own orchestrator context is
   growing heavy at a clean wave boundary while the user is present, record the wave state
   on the epic and offer a clean milestone rotation via `beads-handoff`.

**Continue a finished agent only while its context is small and warm** (messaging/resuming
it per your harness reference), and only when all three hold: its next bead is in the same
area/files chain, it has used about 25 tool uses or fewer, and it finished within the hour
(before prompt caches expire). Pass the new bead, changes on `main`, new boundaries, and
any newly relevant memories; make sure its workspace still exists first (an empty or removed
harness worktree cannot be resumed). Otherwise start a fresh agent on the right tier from
the hand-off notes (asking the retiring agent for notes first if it omitted them). A fresh
harness-isolated agent pulls an earlier `wip:` commit via `git cherry-pick <hash>` then
`git reset --soft HEAD~1`, whereas a plain `git worktree add` directory can be reused in
place.

**When you need running agents to stop** (user request, low quota, plan change), send each
running agent this stop request (where the harness supports mid-turn messaging) rather than
killing it. A killed agent leaves a dirty tree and no note; an agent given this stops within
a tool round or two with a clean tree and a hand-off:

1. Finish only the edit you are in the middle of, and only if it is seconds from done.
2. Run the gates once. Commit every coherent piece that passes, as atomic Conventional
   Commits. Do not push anything new; let an in-flight push finish its CI watch.
3. `bd comment <bead>` with what is committed (hashes, and what each covers), what is
   uncommitted and partial, what the next step is, and the worktree path and branch.
4. Reply with the report format, kept short. Leave the worktree in place.

**When agents stop early** (usage limits, crashes, API errors):

1. **Take stock first.** Inspect each checkout's `git status` and commits since the last
   merge, and `bd show` every bead in flight. Record on the epic what survived.
2. **Never message or revive a dead agent**, not even for one word asking for a hand-off —
   after a reset that re-sends its entire context with no cache. Write the hand-off note
   yourself on each bead from your stock-take, its last checkpoint note, its commits and
   `git diff --stat`: what is committed, what is uncommitted and partial, and the worktree
   path and branch.
3. **Carry on with fresh agents** briefed from those notes, with explicit model tiers and
   within the concurrency cap. An agent taking over a dirty worktree reviews the uncommitted
   changes against the note before committing what passes gates or discarding what it cannot
   account for, and says which in its report.

When a new or changed decision arrives mid-session, record or update it on the bead first,
then message every affected running agent.

## Phase 5 — Close out

Close out only when nothing in scope is ready to build, or everything left needs the user
or a decision only they can make (say which; if unsure whether remaining beads are in scope,
ask rather than stopping):

1. **Verify it yourself:** `main`'s history (signatures if expected, no stray attribution),
   CI on the final commit, and live health for anything deployed.
2. **Write the session result** as a note on the epic: beads shipped (with commits), what
   waits on the user, and what shipped unverified.
3. **Clean up remaining workspaces after the last wave.** For each finished agent you will
   not continue, confirm its branch is merged and its tree is clean, stop any per-worktree
   dev environment (e.g. `ddev delete -Oy`), remove any temporary `.beads/session-brief-*`
   files, and retire/remove the workspace and merged branch per your harness reference.
   Leave anything unmerged or dirty in place and say so.
4. **Save durable session preferences** (lanes, conventions, where things live) via
   `bd remember`, updating existing keys in place rather than duplicating.
5. **Offer ADRs** for autonomous design choices (*proposed* where you or an agent decided,
   *accepted* where the user decided), with a review bead.
6. **Hand off** with a crisp list of what the user must do: pending decisions, visual checks,
   pushes held behind a precondition, people to contact.
