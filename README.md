# AI Coding Agent Skills

A collection of specialized skills for AI coding agents to enhance development workflows. Skills are tool-agnostic instruction sets that work with any AI agent that supports the skills format (Gemini CLI, Claude Code, etc.).

## Installation

Install all skills from this repository into your AI coding agent using the [`skills` CLI](https://skills.sh/docs/cli):

```bash
npx skills add hussainweb/skills
```

This downloads the skills and configures them for use with your AI agent.

## Available Skills

### Development tooling

The environment a project runs in and the toolchain around it, wherever development happens: on a laptop, in a cloud workspace, or in CI.

| Skill | Install | Description |
|-------|---------|-------------|
| [ddev](./skills/tooling/ddev/SKILL.md) | `npx skills add hussainweb/skills@ddev` | Guide command execution in DDEV-based projects — route commands through containers, manage add-ons, and configure services |
| [dev-tooling](./skills/tooling/dev-tooling/SKILL.md) | `npx skills add hussainweb/skills@dev-tooling` | Check or set up a project's toolchain for its stack — jscpd, oxlint on TypeScript 7, Fallow, PHPStan and Drupal coder, Laravel Pint, Boost and LSP, Drupal AI best practices, Ruff and ty, golangci-lint and gofmt — plus Serena and MCP servers for the agent; never replaces a tool the project already uses |
| [wallace](./skills/tooling/wallace/SKILL.md) | `npx skills add hussainweb/skills@wallace` | Measure CSS with Project Wallace before and after a change and steer it by the numbers — fewer distinct token values, lower specificity, simpler selectors, less `!important` — with a summary script that keeps the analyzer's large JSON out of the agent's context |

### Coolify

Deployment and operations on self-hosted Coolify.

| Skill | Install | Description |
|-------|---------|-------------|
| [coolify](./skills/coolify/coolify/SKILL.md) | `npx skills add hussainweb/skills@coolify` | Deploy and operate applications on Coolify v4.1+ — Docker Compose resources, environment-variable conventions, shared databases and Redis, PHP/Drupal deployments, GitHub Actions pipelines, and routing diagnostics |

### Atlassian

Drive Atlassian Cloud products from the command line.

| Skill | Install | Description |
|-------|---------|-------------|
| [acli](./skills/atlassian/acli/SKILL.md) | `npx skills add hussainweb/skills@acli` | Drive Atlassian Cloud (Jira and Confluence) via the `acli` CLI — work items, projects, boards, sprints, pages, spaces, and blogs, with API-token authentication |

### GitHub

Repository automation driven through the `gh` CLI.

| Skill | Install | Description |
|-------|---------|-------------|
| [dependabot-config](./skills/github/dependabot-config/SKILL.md) | `npx skills add hussainweb/skills@dependabot-config` | Write and review `.github/dependabot.yml` — plain weekly schedules with no pinned time, every ecosystem in the repo covered, dependencies grouped by release family, and cooldown/multi-directory options used only where they earn their place |
| [merge-dependabot-prs](./skills/github/merge-dependabot-prs/SKILL.md) | `npx skills add hussainweb/skills@merge-dependabot-prs` | Batch-merge open Dependabot PRs — minor/patch bumps with green checks by default, rebase-merged with branch deletion, with overrides for majors, merge method, and CI gating; replays the updates Dependabot won't rebuild in a combined PR; explains how safe each held-back major bump is for the project |

### Writing and notes

Personal writing voice and note-taking conventions.

| Skill | Install | Description |
|-------|---------|-------------|
| [hussainweb-writing-style](./skills/writing/hussainweb-writing-style/SKILL.md) | `npx skills add hussainweb/skills@hussainweb-writing-style` | Draft and edit blog posts, guides, TILs, and reflections in a conversational, empathetic, structured voice |
| [hussainweb-messages](./skills/writing/hussainweb-messages/SKILL.md) | `npx skills add hussainweb/skills@hussainweb-messages` | Draft and edit Slack messages, emails, team announcements, and release notes in a direct, answer-first voice that skips what the reader already knows |
| [interviewer](./skills/writing/interviewer/SKILL.md) | `npx skills add hussainweb/skills@interviewer` | Conduct interactive Socratic interviews to draw out authentic insights, lived experiences, and nuances from the user before writing or planning |
| [logseq-organization](./skills/writing/logseq-organization/SKILL.md) | `npx skills add hussainweb/skills@logseq-organization` | Format and file Logseq notes to a specific vault's conventions — journals, tags, namespaces, and directory structure |
| [capture-learning](./skills/writing/capture-learning/SKILL.md) | `npx skills add hussainweb/skills@capture-learning` | Capture technical realizations to Logseq as they surface in conversation — non-obvious behaviors, corrected assumptions, and debugged root causes |

### Productivity

Personal and work task capture across tools.

| Skill | Install | Description |
|-------|---------|-------------|
| [akiflow-tasks](./skills/productivity/akiflow-tasks/SKILL.md) | `npx skills add hussainweb/skills@akiflow-tasks` | Capture, draft, and organize the user's action items in Akiflow via the `akiflow` MCP server — deduplicating, resolving projects/folders/tags, separating deadlines from planned dates, and filtering Jira/meeting sources |

## Plugins

Some skills ship inside a plugin instead, alongside behaviour that only an agent's own plugin system can add. A plugin lives at `plugins/<name>/` and holds:

- **`agents/`** — subagent definitions (name, description, tools, prompt) in Antigravity's subagent schema that the plugin's skills delegate to.
- **`plugin.json`** — the manifest Antigravity reads, and **`hooks.json`** beside it for the plugin's Antigravity hooks.
- **`.claude-plugin/plugin.json`** — the manifest Claude Code reads; it points Claude Code at `claude-code/`.
- **`skills/`** — the plugin's skills, the only copy of them. `npx skills` does not install these.
- **`claude-code/`** — Claude Code mods (hooks modules) and Claude Code `agents/` manifests where tool schemas differ, with their types and tests. Other agents never look in here.
- **`.codex-plugin/plugin.json`** and **`codex/`** — the manifest and hooks file Codex reads, where a plugin has them.
- **`core/`** — code more than one agent's hooks share, with its Node tests.
- **`references/`** — reference files that several of the plugin's skills share, where a plugin has them (drupal). Each skill reads them as `../../references/` from its own directory, so there is one copy.

| Plugin | Skills | Claude Code mod |
|--------|--------|-----------------|
| [beads](./plugins/beads) | [beads-init](./plugins/beads/skills/beads-init/SKILL.md), [beads-orchestrate](./plugins/beads/skills/beads-orchestrate/SKILL.md), [beads-handoff](./plugins/beads/skills/beads-handoff/SKILL.md), [beads-trim-memories](./plugins/beads/skills/beads-trim-memories/SKILL.md) — set up the [beads](https://github.com/gastownhall/beads) (`bd`) tracker, embedded or on a Dolt server every clone connects to, run multi-agent sessions over it, hand a conversation off to beads so the next one starts from them, and trim the memories `bd prime` injects | A row above the prompt: the bead in progress, the ready count, deferred beads that are due, how many memories there are, roughly how many tokens `bd prime` injects, and on a Dolt server whether it is reachable. Before a compaction, a checkpoint turn that records the conversation in beads: near your auto-compact point, by holding a `/compact` you type for that one turn, or by holding an idle compaction, which Claude Code retries later. It never compacts on its own; switch it off with the plugin's `checkpoint` option |
| [drupal](./plugins/drupal) | [drupal-new-module](./plugins/drupal/skills/drupal-new-module/SKILL.md), [drupal-review](./plugins/drupal/skills/drupal-review/SKILL.md), [drupal-theme-review](./plugins/drupal/skills/drupal-theme-review/SKILL.md), [drupal-upgrade](./plugins/drupal/skills/drupal-upgrade/SKILL.md) — Drupal 11 and 12, as released: scaffold a module with OOP hooks and no `.module` file, attribute-based plugins and routes; review module code for security, caching and what Drupal 12 deprecated or removed; review themes (Twig, libraries, OOP theme hooks, JS behaviors, SDC, accessibility, responsive images); and run a major version upgrade end to end, 11 → 12 first. All four read one shared [`references/`](./plugins/drupal/references/README.md) library; Drupal 10 and older material is kept apart in its `archive/`. A read-only `drupal-reviewer` agent takes one lens of a large audit (Claude Code and Antigravity) | In a Drupal project, a note in the system prompt naming the site's core and Drush versions and which CLI to use, read from `composer.lock`; and a guard that stops a `drush` call on a site whose Drush 15 runs through `dr`, saying what to run instead. Codex and Antigravity get the guard as a command hook (needs Node 22.18 or newer) |
| [git](./plugins/git) | [conventional-commits](./plugins/git/skills/conventional-commits/SKILL.md) — commit messages per Conventional Commits v1.0.0, with no agent attribution | A row above the prompt: branch, changes, stashes, an operation in progress, diff size, commits on the default branch, and the branch's PR with its checks and review |
| [model-bar](./plugins/model-bar) | — | A row above the prompt: a model picker, context fill, prompt cache state, rate limits and session cost |
| [no-attribution](./plugins/no-attribution) | — | Keeps AI attribution out of commits and PRs. Claude Code: hooks `attribution.text` so no `Co-Authored-By` trailer or "Generated with Claude Code" footer is asked for; stops a `git commit`, `gh`/`glab` call or GitHub/GitLab MCP write that carries one from any AI tool (Claude, Codex, Copilot, Cursor, Gemini and others; message files given with `-F` or `--body-file` included), so the model retries without it; reports attribution left in a commit just made. Codex and Antigravity: the same check as a `PreToolUse` command hook (Node 22.18 or newer); Codex asks you to trust it once with `/hooks`. Neither ever rewrites a command, file or post |
| [system-walkthrough](./plugins/system-walkthrough) | [system-walkthrough](./plugins/system-walkthrough/skills/system-walkthrough/SKILL.md) — build a scroll-driven, single-file HTML onboarding tour of a codebase: C4-shaped scenes in D2, a pinned diagram that reveals, zooms and animates as the story scrolls, every claim linked to the file and line that proves it. Agents: `system-inventory` (evidence-backed inventory of a repository) and `walkthrough-verify` (checks a story's claims against the code) | — |

Install one in Claude Code from this repository's marketplace:

```bash
claude plugin marketplace add hussainweb/skills
claude plugin install no-attribution@hussainweb
```

The Drupal skills were once separate `npx skills` installs (`hussainweb/skills@drupal-review` and so on). They now ship only in the `drupal` plugin (`claude plugin install drupal@hussainweb`), because they share one reference library; remove the old standalone copies after installing it.

`claude plugin marketplace update hussainweb` picks up new versions. To work on them, load the plugin directories instead by listing them in `CLAUDE_CODE_PLUGIN_DIRS` (the `env` block of `~/.claude/settings.json`), or for one session with `claude --plugin-dir <dir>`. Install them in Antigravity with `agy plugin install <dir>`. Run a plugin's mod tests with `claude plugin test plugins/<name>`, and the tests in its `core/` with `node --test plugins/<name>/core/tests/*.ts`.

## Skill Anatomy

Skills are organized by technology or domain: each lives at
`skills/<category>/<skill-name>/`, and a skill directory contains:

- **`SKILL.md`** — The instruction set and metadata (name, description, allowed tools, argument hints).
- **`references/`** — Supporting reference documentation the skill can consult.
- **`evals/`** — Evaluation sets to test the skill's output quality.

## Adding New Skills

1. Create a new directory under the appropriate category in `skills/` (or create a new category directory).
2. Add a `SKILL.md` with frontmatter metadata and instructions.
3. Optionally add `references/` and `evals/` directories.
4. Update this README with the new skill.
