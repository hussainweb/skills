# Major Version Upgrade Philosophy

## How Drupal Major Versions Work

Drupal follows a **continuous upgrade path** philosophy built on three principles:

1. **Deprecate in minor, remove in major.** APIs are deprecated with `@trigger_error()` in minor releases (11.1 through 11.5) and removed in the next major (12.0). The `@deprecated` docblock always names the replacement.

2. **The last minor is the bridge.** The last minor of the old major (11.5.x) and the first release of the new major (12.0.0) are functionally identical — 12.0 is 11.5 with deprecated code removed, dependencies bumped and platform requirements raised. Upgrading on the last minor means you are already running the new codebase; you just need to stop calling removed APIs. Drupal 12 makes the bridge mandatory: its release notes require a site to be on 11.5 before it updates.

3. **No content migration.** A major upgrade is an in-place update: `composer update` + `drush updatedb`. There is no content migration step.

## What Changes in a Major Version

| Always changes | Sometimes changes | Never changes |
|---|---|---|
| Deprecated APIs removed | Default themes replaced | Content model |
| PHP minimum version raised | Core modules moved to contrib | Config management workflow |
| Symfony components upgraded | Twig version bumped | Composer-based install |
| Database minimum versions raised | JavaScript libraries replaced | Entity API fundamentals |
| Drush major version required | Hook system evolution | Plugin system fundamentals |

## Semantic Versioning in Drupal

```
MAJOR.MINOR.PATCH
  │      │     └── Bug fixes, security patches. Safe to apply immediately.
  │      └──────── New features, deprecations added. BC guaranteed.
  └─────────────── Deprecated code removed. BC breaks allowed.
```

- **Minor releases** (~every 6 months): add features, add deprecations, but never break existing public APIs.
- **Major releases** (~every 2-3 years): remove all code deprecated in the previous major's lifecycle. Upgrade Symfony and PHP requirements.

## Dependencies Drive Major Releases

Drupal's major release cadence is tied to its dependencies, particularly Symfony:

- Drupal 11: Symfony 7 → Drupal 12: Symfony 8.2
- When Symfony reaches end-of-life, Drupal must release a new major to adopt the next Symfony LTS.
- PHP version requirements follow a policy of requiring the newest stable PHP at the first beta: Drupal 11 needs PHP 8.3, Drupal 12 needs PHP 8.5.
- PHPUnit majors ride along (Drupal 11: PHPUnit 11, Drupal 12: PHPUnit 12.5), which is why test suites need attention at every major.

Plan ahead by tracking the end-of-life dates of Drupal, Symfony, and PHP. When Symfony's current LTS is nearing EOL, expect a new Drupal major within 6-12 months. The current schedule: Drupal 12.0.0 and 11.5.0 were released on 10–11 December 2026 and Drupal 10 reached end of life the same week. 12.1 and 11.6 follow in June 2027, 12.2 and 11.7 (the last Drupal 11 minor) in December 2027. Security support for 11.5.x and 12.0.x ends on 18 August 2027, Drupal 11 ends in early December 2028 and Drupal 12 in early December 2030.

## The Upgrade Mindset

> "Remediate deprecations when they become known in minor versions, not when they get delivered by major releases."
> — *Drupal 10 Masterclass*

The cost of upgrading is proportional to how long you wait. Teams that fix deprecations as part of regular maintenance during minor upgrades have almost zero cost at major version boundaries. Teams that defer all deprecation work to major upgrade time face a large, risky batch of changes.

**Rule:** Treat deprecation warnings as bugs. Fix them in the same sprint they appear, not in a future "upgrade project."

## Key Concepts

### Schema Versions

Drupal tracks each module's database state via a **schema version** number stored in `key_value`. The base schema version follows the major version (11000 for Drupal 11, 12000 for Drupal 12). Update hooks increment this number. Each major also removes old update hooks and raises `hook_update_last_removed()`; a site whose schema versions are older than that marker cannot update and must go through an intermediate release first (11.5 for Drupal 12).

### Update Hooks vs. Post-Update Hooks

| | `hook_update_N()` | `hook_post_update_NAME()` |
|---|---|---|
| File | `*.install` | `*.post_update.php` |
| Purpose | Schema changes (add/drop columns, tables) | Data migrations, config updates |
| Ordering | Numeric order (12001, 12002, ...) | Declaration order in file |
| Runs | Once per schema version | Once per function name |
| Batch support | `$sandbox` parameter | `$sandbox` parameter |

Both are triggered by `drush updatedb` or `/update.php`.

### core_version_requirement

Every module and theme declares which Drupal major versions it supports in its `*.info.yml`:

```yaml
# Compatible with current and next major:
core_version_requirement: ^11.5 || ^12

# Only the new major:
core_version_requirement: ^12
```

During the upgrade window, support both versions (`^N.last || ^N+1`) so the module works on either. Pin the minor on the old side when the code uses APIs that only exist there (OOP theme hooks need 11.3, `#[Route]` attributes need 11.4, `#[HookDependsOnModule]` needs 11.5).

## Tools for Major Upgrades

| Tool | What it does |
|---|---|
| **Upgrade Status** (`drupal/upgrade_status` 5.x for Drupal 11 and 12) | Scans custom and contrib code for deprecations, missing compatibility declarations, and environment issues. The primary pre-upgrade audit tool. |
| **Drupal Rector** (`palantirnet/drupal-rector` 1.3+) | Automated code rewriting — replaces deprecated API calls with their successors. Has a set list per target version (`Drupal12SetList::DRUPAL_12`) and a hook-to-OOP converter (`DrupalSetList::HOOK_CONVERT`). |
| **PHPStan + drupal rules** (`mglaman/phpstan-drupal` 2.5+ with PHPStan 2.3+, and `phpstan/phpstan-deprecation-rules`; all three come with `drupal/core-dev`) | Static analysis that catches deprecated function calls, class usage, and method signature issues. Integrates into CI. Add core's `TestClassClassMetadata` / `TestClassMethodMetadata` rules to catch PHPUnit annotations and core's disallowed-calls config to catch weak hashes. |
| **Change records** (`drupal.org/list-changes/drupal`) | Official database of API and usage changes per release. The authoritative reference when a deprecation replacement is unclear. Filter by `to_branch=12.0.x` and `11.5.x`. |
| **Deprecated and obsolete extensions** (`drupal.org/docs/core-modules-and-themes/deprecated-and-obsolete`) | The official table of core modules and themes that moved to contrib, with the contrib project for each. |
