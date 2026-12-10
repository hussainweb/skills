# Harness mechanics: Antigravity

Load this file when `invoke_subagent` or `run_workflow` is in your active tool declarations.

## Tool and primitive mapping

| Action | Antigravity primitive |
|---|---|
| Batch upfront questions (Phase 1) | `ask_question` (put recommended option first, prefixed with `(Recommended)`) |
| Optional Phase 0 read-only epic triage (8+ beads) | `run_workflow` (`parallel()` over bead IDs with `model="flash_lite"` and a JSON `schema`) |
| Shared brief + worker definition (Phase 3) | `define_subagent` (`Name="beads-worker"`, `EnableWriteTools=true`, `EnableMCPTools=true`, `EnableSubagentTools=false`, shared brief in `SystemPrompt`) — or `TypeName="self"` with a `.beads/session-brief-<kind>.md` file |
| Spawn implementation or wave-verifier agent | `invoke_subagent` (`TypeName`, `Role`, `Prompt`, `Model`, `Workspace`) |
| Wait for running subagents | **End your turn** (call no more tools). Reactive wakeup resumes you when a subagent messages back — never poll `manage_subagents(Action="list")` or run shell `sleep` |
| Resume warm agent or send graceful stop / mid-flight decision | `send_message` (`Recipient: <conversationId>`, `Message: ...`) |
| Retire finished agent and delete its harness workspace | `manage_subagents` (`Action: "kill"`, `ConversationIds: [...]`) — **only after** landing its commits onto local `main` |

Do **not** call `swarm` unless the user explicitly invoked `/swarm` in this conversation: Antigravity forbids starting a swarm unprompted, and `/swarm` workers run without plugins or MCP servers and default to one shared model. Do **not** wrap implementation waves in `run_workflow`: if one writer in `parallel()` fails, `run_workflow` cancels all sibling writers mid-edit.

## Model tiers

`invoke_subagent` accepts only four `Model` enum strings (never model display names):

- **Small, fast:** `"flash_lite"`
- **Mid:** `"flash"`
- **Strong:** `"pro"`
- **Session model:** `"inherit"`

Antigravity's tool prompt asks you to default to `"inherit"` unless the user requested otherwise. Naming the proposed tier map in Phase 1 and getting the user's go-ahead satisfies that check so you can pass `"flash_lite"`, `"flash"` and `"pro"` explicitly.

If the coordinator session itself runs on Antigravity's **`Orchestrator`** mode, skip the Phase 1 advice to switch the session to a cheaper model: `Orchestrator` already pairs a frontier planner with a fast executor for tool checks. Still set explicit `Model` tiers on spawned workers so mechanical and mid-tier slices do not all inherit `Orchestrator`.

## Workspaces and cleanup

- **Parallel code-only lanes in the current repo:** pass `Workspace: "share"` (an isolated working copy sharing the repository's object store). If you use `Workspace: "branch"` (an isolated clone), fetch its branch into the main checkout (`git fetch <subagent-workspace-path> <branch>`) before retiring the subagent, since commits in a clone are not in the main repo's object store yet.
- **Sequential browser-verified beads (main checkout), read-only wave verifiers, or code in a separate repo (self-managed `git worktree add`):** pass `Workspace: "inherit"`. (When a built-in `browser` subagent or `/browser` is available on the host, visual verification can run sequentially against the main checkout's dev server.)
- **Skip the Phase 3 worktree-guard probe** unless a custom `PreToolUse` command-rewriting hook is colliding with `git`; Antigravity has no worktree compound-command guard. If you do run a probe, launch it and end your turn to receive its report.
- **Land before `kill`:** `manage_subagents(Action="kill")` permanently terminates the subagent **and deletes its `share`/`branch` workspace**. Rebase onto `main`, rerun gates, and fast-forward `main` before calling `kill` (rather than running `git worktree remove` manually on harness-managed workspaces). Keep the subagent idle (un-killed) only while you may still continue it via `send_message`.
- **Shared brief scope:** putting the shared brief in `define_subagent`'s `SystemPrompt` saves a file read on every worker and avoids non-workspace file permission prompts in `request-review` mode (reading `<appDataDir>/brain/.../scratch/` from an isolated workspace prompts outside `auto` mode).
