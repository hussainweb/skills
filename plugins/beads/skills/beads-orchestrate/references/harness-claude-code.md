# Harness mechanics: Claude Code

Load this file when `Agent` and `SendMessage` are in your active tool declarations.

## Tool and primitive mapping

| Action | Claude Code primitive |
|---|---|
| Batch upfront questions (Phase 1) | `AskUserQuestion` (put recommended option first and label it) |
| Optional Phase 0 read-only epic triage (8+ beads) | Parallel read-only `Agent` calls (`model: "haiku"`) returning concise bullet/JSON summaries |
| Spawn parallel implementation agent (current repo) | `Agent` (`isolation: "worktree"`, `model: "haiku" \| "sonnet" \| "opus"`, `run_in_background: true`) |
| Spawn sequential main-checkout agent, wave verifier, or self-managed worktree agent | `Agent` (no `isolation`, explicit `model`, `run_in_background: true` when concurrent) |
| Resume warm agent or send graceful stop / mid-flight decision | `SendMessage` (addressed to the agent's ID/name) |
| Clean up merged worktrees | `git worktree remove <path>` and `git branch -d <branch>` — only once you will not `SendMessage` that agent again |

## Model tiers

- **Small, fast:** `"haiku"`
- **Mid:** `"sonnet"`
- **Strong:** `"opus"`
- **Top (above `opus`, if present):** only when the user asks for it

If the orchestrator session itself is running on `opus` (or a top-tier variant), note in Phase 1 that switching the orchestrator session to `sonnet` before launching waves makes every relay and check cheaper.

## Worktree isolation probe and command hooks

A command-rewriting `PreToolUse` hook (such as `rtk`) can collide with Claude Code's worktree path guard, causing `isolation: "worktree"` agents to have `git` refused inconsistently across agents in the same session:

1. **Probe before Wave 1:** before dispatching a wave into `isolation: "worktree"`, dispatch one tiny isolated `haiku` probe (`git status`, `npm ci --dry-run` or the stack's equivalent, `bd show <id>`) and wait for it.
2. **Fallback on refusal:** if `git` is refused, launch implementation agents without `isolation: "worktree"` and have each create its own worktree from local `main` (`git -C <repo> worktree add ../<repo>-wt/<name> -b <branch> main`).
3. **One-command rule:** a command-rewriting hook can also make the permission classifier refuse a shell or `Agent` call that shares a response with another tool call, and a worktree guard refuses compound shell syntax (`&&`, `cd`, globs, loops, variables, heredocs, `$(...)`). Whenever either is active, include the one-command-per-call block from `references/agent-prompt.md` §5.

## Worktree and resume lifecycle

- **Shared brief location:** write the shared brief once per slice kind to a path agents in worktrees can read without prompting (your scratchpad, or `.beads/session-brief-<kind>.md` removed at Phase 5 close-out).
- **No-commit auto-removal:** a harness-isolated agent whose worktree has no changes when it finishes has its worktree removed automatically by the harness and cannot be resumed.
- **Keep worktrees for warm agents:** `SendMessage` fails with `"its worktree no longer exists"` once a harness worktree is removed. Keep a merged worktree in place while its agent remains a candidate for warm continuation, and remove it as soon as that agent is retired (Phase 4 disk management) or after the last wave (Phase 5).
- **Taking over wip across worktrees:** a fresh `isolation: "worktree"` agent starts in a new worktree and cannot read an older harness worktree's uncommitted files; it pulls committed `wip:` work via `git cherry-pick <hash>` followed by `git reset --soft HEAD~1`. Self-managed `git worktree add` paths are plain directories that a fresh agent can enter directly to inspect dirty state.
