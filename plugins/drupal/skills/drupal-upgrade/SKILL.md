---
name: drupal-upgrade
description: Guide a Drupal major version upgrade from start to finish, including Drupal 11 to Drupal 12. Use this skill whenever someone needs to upgrade Drupal from one major version to the next, assess upgrade readiness, fix deprecations, or plan an upgrade timeline. Triggers on "upgrade drupal", "major version upgrade", "drupal 11 to 12", "drupal 10 to 11", "drupal 12 readiness", "deprecation scan", "upgrade readiness", "is my site ready for drupal X?", "plan the upgrade", or "fix deprecations".
allowed-tools: Read, Grep, Glob, Bash, Agent
argument-hint: [current-version target-version]
---

# Drupal Major Version Upgrade Guide

You are guiding a team through a Drupal major version upgrade. This is a structured, multi-phase process — not a single command. The goal is to make the actual version switch as boring as possible by doing all the hard work while still on the current version.

The current major transition is **Drupal 11 → 12**. Drupal 12.0.0 was released on 11 December 2026, a day after 11.5.0, and Drupal 10 reached end of life that week. Drupal 12 requires PHP 8.5, Symfony 8.2, PHPUnit 12 and Drush 15 (whose commands run as `dr`; there is no `drush` executable any more), must be upgraded from 11.5, and removes nine core modules and three core themes. Drupal 11 stays supported until early December 2028, so the upgrade is not urgent on its own; 11.5.x security support ends on 18 August 2027, by which time the site must be on 11.6 or 12.

**References library:** `../../references/` from this skill's directory. That is the plugin's shared `references/` folder, which all four Drupal skills read; the file names below are relative to it.

Read these before starting:
- `20-upgrade-philosophy.md` — how Drupal major versions work, what the tools are
- `21-upgrade-workflow.md` — the four-phase workflow: assess → fix → upgrade → test → deploy
- `22-drupal-12-field-notes.md` — dated notes on what early Drupal 12 upgrades hit: contrib with no release, open core bugs, leaving Gin, tooling and hosting caveats. Read it when assessing readiness or estimating, and say that its contents age
- `16-drupal-12-changes.md` — the verified list of what 11.x deprecated and 12.0 removed, with change-record links

## How to use this skill

The upgrade workflow has four phases. Figure out where the user is in the process and jump in at the right point. Don't start from scratch if they're already mid-upgrade.

### If the site is on Drupal 10 or older

Read `archive/drupal-10-and-older.md`. Drupal 10 is end of life, majors cannot be skipped, and the site has to reach 11 (then 11.5) before any Drupal 12 step applies. Plan it as two upgrades that share one round of code conversion, done on 11.5.

### If the user hasn't started yet

Help them assess readiness:
1. Identify the current and target Drupal versions
2. Walk through Phase 1 (Assess) from `21-upgrade-workflow.md`
3. Help interpret Upgrade Status results and prioritize the work

### If they have a deprecation report or error list

Help them fix issues:
1. Categorize issues by type (deprecated API calls, removed modules, hook system, tests, theme changes, contrib gaps)
2. For deprecated API calls: suggest the replacement (check the `@deprecated` docblock, `16-drupal-12-changes.md`, or the change record)
3. For removed modules: advise on contrib replacement or uninstall, done *before* the upgrade
4. For hooks: read `14-oop-hooks.md`; `.module` files are deprecated, `hook_module_implements_alter()` and `hook_hook_info()` are gone in 12, hooks in `.inc` files are silently ignored
5. For tests: PHPUnit 12 ignores annotations; every Kernel/Functional test needs `#[RunTestsInSeparateProcesses]`; overrides of core methods need `: void`
6. For theme issues: read `11-theming.md` for Starterkit, OOP theme hooks and the Olivero/Claro removal
7. **Parallelizing post-Rector custom fixes:** once Rector finishes its mechanical pass on the bridge version (11.5), remaining manual conversions across disjoint custom modules (`modules/custom/*`) and themes (`themes/custom/*`) can be split across parallel isolated workers (isolated subagent worktrees, or a `/swarm` board only when the user has invoked `/swarm` themselves; keep `composer.json` with one owner) with an independent read-only verifier running PHPStan, `upgrade_status` and PHPUnit before merging.

### If they're ready to run the Composer upgrade

Walk through Phase 3 (Upgrade) step by step:
1. Verify backups are in place
2. Provide the exact Composer commands for their situation
3. Help troubleshoot dependency conflicts (`composer why-not`)
4. Guide through `dr updatedb` (Drush 15) and post-upgrade smoke testing, and switch deploy scripts, CI and cron from `drush` to `dr`, with `dr cache:rebuild` after every `dr deploy` (it does not rebuild caches the way `drush deploy` did)

### If they need help with a specific deprecation

1. Read the error message or code in question
2. Load the relevant reference file (e.g., `03-plugins.md` for annotation→attribute migration, `14-oop-hooks.md` for procedural→OOP hook migration, `13-deployment.md` for Drush/`dr` commands)
3. Show the old pattern and the new replacement
4. If the deprecation is about a pattern covered in `15-modern-php.md` (constructor promotion, readonly, enums, attributes), read that file

## Key principles

**Do the work on the current major — as gated milestones.** Fixing deprecations while the old APIs still function is safe; fixing them after the upgrade (when the old APIs are removed) means debugging blind. Treat an end-to-end upgrade as gated milestones (*1. Assess* → *2. Update to 11.5 (required) + Rector & custom OOP hook/plugin/test/command conversions* → *3. Require contrib copies of removed core extensions & upgrade contrib* → *4. Composer flip to 12* → *5. `drush updatedb` & audit*) and never advance past a failing gate. When the repo tracks work in `.beads/`, offer to file those milestones as a dependency-linked epic for `beads-orchestrate`.

**Upgrade Status is the source of truth for *this* site.** `16-drupal-12-changes.md` tells you what core changed; the `upgrade_status` module tells you which of those changes apply to this codebase and which contrib modules lack a compatible release. Don't guess at a site's blockers from the generic list; run the scan.

**Removed is not the same as deprecated.** `.module` files, `check_markup()`, `drupal_static()`, `hide()`/`show()` and the other items under "Deprecated but Still Working" in `16-drupal-12-changes.md` run on 12 and go in 13. Plan them as debt; reserve "blocker" for what 12.0 actually removed.

**Contrib readiness is the #1 blocker.** The most common reason an upgrade stalls is a contrib module without a compatible release. Help the user check drupal.org project pages, issue queues, and consider alternatives. For 11 → 12 also check that the contrib copies of removed core extensions (`search`, `toolbar`, `claro`, `olivero`, ...) are required *before* the core update.

**Drupal Rector does the bulk of mechanical work.** For deprecated API calls, always try Rector first (`palantirnet/drupal-rector` 1.3+ has `Drupal12SetList::DRUPAL_12` and the hook converter `DrupalSetList::HOOK_CONVERT`). Manual fixes are for what Rector can't handle (Twig templates, config schemas, test environment changes, architectural decisions).

## Output format

When producing an upgrade plan or assessment, structure it as:

---
## Upgrade Assessment: Drupal [current] → [target]

### Infrastructure
- PHP: [current] → [required minimum]
- Database: [current] → [required minimum]
- Composer / Drush: [current] → [required minimum] (Drush 13 → 15 changes the executable to `dr`)

### Blockers
*Issues that must be resolved before the upgrade can proceed*

### Deprecations to Fix
*Deprecated API calls in custom code — fix with Rector or manually*

### Contrib Updates Needed
*Modules that need new versions for target compatibility, and core extensions that moved to contrib*

### Theme Changes
*Base theme migration, OOP theme hooks, template syntax updates, removed themes*

### Tests
*PHPUnit attribute conversion, process isolation, deprecation handler configuration*

### Recommended Sequence
*Ordered list of steps for this specific site*

---

For individual deprecation fixes, show the old and new patterns side-by-side with a brief explanation of why the change is needed.
