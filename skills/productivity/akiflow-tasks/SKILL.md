---
name: akiflow-tasks
description: >-
  Capture, draft, and organize the user's personal and work action items in Akiflow via the
  `akiflow` MCP server. Use whenever an action item for the user surfaces in conversation,
  PR reviews, Jira issues, emails, Slack threads, or meeting notes (Fynn, Wispr Flow), or when
  the user asks to add a task, set a reminder, or pull action items from meetings or messages.
---

# Akiflow Tasks

Capture action items that belong to the user into Akiflow using the `akiflow` MCP server, without breaking the flow of work or cluttering Akiflow with duplicates.

## What to Capture (and What to Skip)

Capture anything **the user** has to do — work or personal:
- Explicit requests ("add this to Akiflow", "remind me to…") or commitments ("I'll send it Friday", "after the release I need to…").
- Requests directed at the user in content you read: PR reviews, Jira comments, Fynn (work) or Wispr Flow (personal) meeting notes, emails, or Slack threads.
- Steps only the user can take: approve, pay, sign, request access, talk to someone, or check an external console.
- Time-anchored follow-ups ("rotate this key in 90 days", "check the logs Monday").

Skip:
- Work you will finish in the current session.
- Other people's action items.
- Agent work inside a repository (track that in `beads` via `bd` when `.beads/` is present).
- **Jira issues** that are resolved or closed, regardless of assignee. For open assigned issues, check the latest comment — only capture a task if it asks something of the user or leaves the next step with them.

## Confirm vs. Add Directly

- **Default (ask first):** Draft the proposed tasks at the end of your reply (title, project/folder, tags, deadline/planned date if any, and source) and create them once the user confirms.
- **Add directly** only when unambiguous — the user explicitly asked for the task/reminder, or stated a clear commitment.
- Always close with a compact summary line of what was added, including each task's Akiflow link (`url`, i.e. `https://link.akiflow.com/tasks/{id}`).
- If the `akiflow` MCP tools are not connected in this session, say so and list the tasks in the reply instead of writing them to a TODO file, note, or bead.

## Workflow Before Creating a Task

Keep bulk Akiflow reads out of the main conversation's context:
- **Prefer a lightweight subagent for reads:** Where the harness supports subagents with MCP access, delegate steps 1–4 below to a disposable lightweight/fast subagent (on Antigravity, use `self` on `flash_lite` or `flash` rather than `research`, which has no MCP access; when subagents are async-only and you are merely drafting a quick inline confirmation, tightly scoped inline calls filtered by script avoid an extra turn boundary). Have it return **only** the user's relevant workflow preferences, 0–3 candidate duplicate tasks (ID, title, URL), the resolved `project_id` / `folder_id` (or suggestion to create one), and resolved `tags_ids` — never the full task list.
- **Filter spilled outputs with a script:** If an MCP response is large enough that the harness spills it to a file on disk, never read the full file into context; filter it with `rg` or a short script for keywords from the candidate task title or source link.
- **Cache within the session:** Reuse `get_user_context`, `list_projects`, and `list_tags` results for the rest of the session rather than re-fetching them for every task.

1. **Load user context first:** Call `get_user_context` once at the start of any conversation where you will create or plan tasks, and follow the user's Akiflow workflow preferences and local timezone.
2. **Check for duplicates (tightly scoped):** Akiflow has no search-by-title tool. Call `list_tasks` with `status: "inbox"` and `get_schedule` (`entities: "tasks"`, `overdue_mode: "with_overdue"`, covering today through the next 7 days). Widen the schedule window (up to 30 days) only when the task carries a later deadline or comes from a re-processed source such as Jira or meeting notes. If a matching open task already exists, update it with `edit_task` rather than creating a duplicate.
3. **Resolve project and folder:** Call `list_projects` (returns all projects with their `folder_id`/`folder_name`, plus all folders including empty ones).
   - Reuse an existing project whenever one matches the client, repo, or area (match case-insensitively and semantically).
   - If nothing fits, you may create a project with `create_project` (and a top-level folder with `create_folder` if needed; folders cannot be nested). Always inspect `list_projects` first — both tools allow duplicate names.
4. **Resolve tags:** Call `list_tags`.
   - Always include the `agent` tag (create it with `create_tag` if missing).
   - Add other cross-cutting tags only when they aid filtering (e.g., `waiting-for`, `quick-win`, or `work`/`personal` when no project implies it). Reuse existing tags — `create_tag` also allows duplicate names.
   - Pass resolved UUIDs in `tags_ids` (unknown IDs are silently dropped).

## Creating the Task (`create_task`)

- **Required fields:** Always pass `title` (action-oriented, e.g., `"Send Acme the revised SOW"`) and `status` explicitly (`"inbox"`, `"planned"`, or `"someday"` — there is no default).
- **Source context:** Put where the task came from and why in `description` (meeting name and date from Fynn/Wispr Flow, email subject and sender, Jira key, repo/PR link) so it makes sense later out of context. Pass reference URLs in `links` (URLs written in `description` are also auto-attached).
- **Dates and planning:**
  - **No date stated:** Set `status: "inbox"` with no placement fields.
  - **Due date stated:** Set `deadline` (`YYYY-MM-DD`, independent of `status`/placement). Plan the task (`status: "planned"` with `start_datetime` or `plan_week`) ahead of the deadline based on effort, relevance, and current load from `get_schedule` (ignore `[view-only]` and `[free]` events as conflicts). When effort or timing is unclear, plan sooner rather than later.
  - **Schema constraints:** `start_datetime`, `plan_week`, and `plan_month` are mutually exclusive with each other and rejected when `status` is `"inbox"` or `"someday"`. Use naive local wall-clock datetimes (`YYYY-MM-DD` or `YYYY-MM-DDTHH:MM:SS`, no timezone offset). Prefer `plan_week` (`YYYY-MM-DD` or `YYYY-WW`) or `plan_month` (`YYYY-MM`) over a specific day when only a week or month is named.
- **Priority:** Use `NONE`, `LOW`, `MEDIUM`, or `HIGH` when warranted. Never set `GOAL` unless the user explicitly calls the task a goal.

## Guardrails

- Never complete (`complete_task`), delete (`delete_task`), or reschedule/move (`plan_task`, `move_task_to_inbox`, `edit_task`) existing tasks unless the user explicitly asks (updating a matched duplicate's description with new context is fine).
