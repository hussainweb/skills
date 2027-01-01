# Harness mechanics: OpenCode and portable runtimes

Load this file when neither `invoke_subagent` nor `Agent` + `SendMessage` is in your active tool declarations (for example OpenCode's `task` tool, Codex, Gemini CLI, or single-agent environments).

## Tool and primitive mapping

| Action | OpenCode / portable primitive |
|---|---|
| Batch upfront questions (Phase 1) | `question` tool if available; otherwise numbered plain-text questions with `(Recommended)` first |
| Spawn implementation or wave-verifier agent | `task` (`subagent_type: "general"` for writers, `"explore"` or read-only profile for triage/verifiers, `model: "<provider/model>"`), or the runtime's subagent tool |
| Resume warm under-budget agent | Pass the returned `task_id` / session ID back to `task` (where supported); otherwise start a fresh agent from the bead's hand-off notes |
| Graceful stop mid-turn | Where mid-turn messaging is unavailable, rely on the ~50-tool-call budget and per-commit `bd comment` checkpoints so no run grows large enough to leave unrecoverable state |

If the runtime has **no subagent tool at all**, tell the user with the Phase 1 pace note and execute the wave plan sequentially one group at a time in isolated branches/worktrees, committing atomically and recording `bd note` checkpoints after each commit.

## Model tiers

Map the plan's logical tiers (`small`, `mid`, `strong`) onto concrete `provider/model` identifiers (or pre-configured subagent profiles in `.opencode/agents/` / `opencode.json`) from the provider active in this session — for example a fast Flash/Haiku/Mini model for `small`, Sonnet/Flash/GPT-mid for `mid`, and Opus/Pro/top reasoning for `strong`. If the runtime cannot set a model per subagent, tell the user in Phase 1 that every agent runs at the session model's cost.

## Worktrees and shared briefs

Most portable subagent tools (including OpenCode's `task`) share the parent working directory by default rather than creating harness-managed git worktrees:

- **Skip the harness worktree isolation probe.** Instead, have every parallel implementation agent create and work inside its own git worktree branched from local `main` (or the current remote base when pushed and current):
  ```bash
  git -C <repo> worktree add ../<repo>-wt/<name> -b <branch> main
  ```
- **Sequential main-checkout work** (browser-verified beads) runs one agent at a time in the main checkout; never merge into the main checkout while an agent is working there.
- **Shared brief file:** write the shared brief once per slice kind to `.beads/session-brief-<kind>.md` (uncommitted, deleted in Phase 5 before close-out) or a workspace scratch path so every worktree agent reads it with one file read.
- **Cleanup and recovery:** because `../<repo>-wt/<name>` is a plain directory, a fresh recovery agent can inspect `git status` and `git diff` directly inside a dirty worktree after an interrupted run. Once a branch's commits are rebased and fast-forwarded onto `main` and no further agent needs that worktree, stop any per-worktree dev environment and run `git -C <repo> worktree remove ../<repo>-wt/<name>` and `git -C <repo> branch -d <branch>`.
