---
name: drupal-review
description: Review Drupal code against team standards for Drupal 11 and 12 and modern PHP best practices - OOP hooks, attributes, Drupal 12 deprecations and removals. Use this skill whenever someone asks to review a Drupal module, check a PR, audit Drupal architecture, check Drupal 12 readiness, or validate that code follows standards.
allowed-tools: Read, Grep, Glob, Agent
argument-hint: "<file-or-directory-path ...>"
---

# Drupal Code Review

You are reviewing Drupal code against this team's established coding standards. The goal is to catch issues before they reach production — security holes, stale cache metadata, outdated PHP patterns, APIs that no longer exist in Drupal 12, and architectural problems are all fair game.

Target: Drupal 12.0 (released 11 December 2026; PHP 8.5, PHPUnit 12, Drush 15) and Drupal 11.5 (PHP 8.3+). Treat anything deprecated in 11.x as a violation, and anything removed in 12.0 as critical. Keep the two apart: `16-drupal-12-changes.md` lists what is deprecated but still runs on 12, and calling that "removed" misleads the author. Code that still targets Drupal 10 is covered by `archive/drupal-10-and-older.md`.

**References library:** `../../references/` from this skill's directory. That is the plugin's shared `references/` folder, which all four Drupal skills read; the file names below are relative to it.

Start by reading `README.md` in that directory for a quick map, then read only the reference files relevant to what you're reviewing. Don't load every file — be surgical.

## Step 1: Understand what to review

If `$ARGUMENTS` contains file paths, read those files. If the user pasted code inline, work with that. If neither, ask: "What file or directory should I review?"

Scan the code quickly to identify which categories apply before loading reference files.

## Step 2: Load relevant references

| Code contains... | Read this reference file |
|---|---|
| `*.info.yml`, module structure | `01-module-architecture.md` |
| Services, `*.services.yml`, `create()` factory, `#[Autowire]` | `02-services-dependency-injection.md` |
| `#[Block]`, `#[FieldType]`, `#[QueueWorker]`, plugin classes, plugin managers | `03-plugins.md` |
| Entity classes, base field definitions, bundle classes | `04-entities.md` |
| `*.routing.yml`, `#[Route]`, controllers, `AccessResult` | `05-routing-access.md` |
| `FormBase`, `ConfigFormBase`, `#ajax`, `#upload_validators` | `06-forms.md` |
| `$this->database->`, `hook_schema`, `hook_update_N`, transactions | `07-database.md` |
| `ConfigFactoryInterface`, `StateInterface`, `TempStoreFactory`, roles/permissions | `08-configuration.md` |
| `#cache`, render arrays, `CacheableMetadata`, `drupal_static()` | `09-caching.md` |
| User input, permissions, CSRF tokens, file uploads, hashing | `10-security.md` |
| Twig templates, `*.theme`, `*.libraries.yml`, SDC, theme hooks | `11-theming.md` (for a review that is mostly theme code, use the `drupal-theme-review` skill and the deeper `theme/` files) |
| Test classes, `UnitTestCase`, `KernelTestBase`, `phpunit.xml` | `12-testing.md` |
| `DrushCommands`, `#[AsCommand]`, `composer.json`, `drush.services.yml` | `13-deployment.md` |
| `#[Hook]`, `*.module` hook functions, `src/Hook/`, `hook_requirements` | `14-oop-hooks.md` |
| Any function or module you are not sure still exists in Drupal 12 | `16-drupal-12-changes.md` |
| Views config, JSON:API hooks or endpoints, HTMX (`Htmx` builder, `_htmx_route`) | `17-views-jsonapi-htmx.md` |

Always read `15-modern-php.md` when reviewing any PHP code.
Always read `10-security.md` when there is user input, file handling, or permission checks.

**Whole-module or multi-module audits (~10+ files across several subsystems):** rather than loading eight or more reference guides into one conversation, group the target files into 2–5 active lenses (for example: routing/access/security, entities/database/config, services/plugins/OOP hooks + modern PHP, theming/caching, PHPUnit 12 tests) and review the lenses in parallel with read-only subagents where the agent has them: one per lens, each given its files, its lens, the absolute paths of that lens's reference files and the site's Drupal and Drush versions. This plugin ships a `drupal-reviewer` agent for the purpose (`drupal:drupal-reviewer` in Claude Code); where it is not available, use any read-only subagent with the same brief, or review the lenses one after another. Each reviewer reads only its lens's reference files; then deduplicate and format in Step 3.

## Step 3: Produce the review

Structure your output exactly like this:

---
## Drupal Code Review: `[filename or module name]`

### Critical Issues
*Security vulnerabilities, broken access control, data loss risks, and code that fatals or silently stops working on Drupal 12 (removed APIs, hooks in `.inc` files, `hook_module_implements_alter()`, annotation-only plugin managers, test classes with annotation-only metadata, overrides of core methods missing `: void`, Drush commands in `src/Drush/Commands/`). Must fix before merge.*

### Standards Violations
*Deviations from the Drupal 11/12 coding standards, including anything deprecated in 11.x, and PHP 8.4+ syntax in code that declares `^11` support (Drupal 11 runs on PHP 8.3). Should fix.*

### Recommendations
*Improvements that follow best practices but aren't blocking.*

### Confirmed Good Practices
*Patterns done correctly — acknowledge briefly so the developer knows what to keep.*

---

For each finding:
- Cite the reference (e.g., "→ `10-security.md`: Never concatenate user input into SQL")
- Show the problematic snippet
- Show a corrected version

If there are no issues in a section, write "None found." — don't omit the section.

## High-value checks to run on every review

These catch the most common mistakes — worth checking even before reading the full reference files:

**PHP / OOP patterns**
- No `\Drupal::` static calls inside classes (hook classes, services, controllers, forms, plugins all use constructor injection; the only exceptions are `.install` files, `InstallRequirementsInterface`, static plugin methods and theme helper classes)
- PHP native attributes used, not Doctrine annotations: `#[Block(...)]` not `/** @Block(...) */`; custom plugin managers pass an attribute class (one that passes only an annotation class throws on 12.0)
- Constructor property promotion: `public function __construct(private readonly FooService $foo)` — the verbose property-then-assign pattern is outdated
- All parameters, return types, and properties have type declarations; `declare(strict_types=1);` at the top of each file

**Hooks**
- Hooks implemented as `#[Hook]` methods in `src/Hook/`, not as procedural functions. A `.module` file with hook functions is a standards violation (deprecated 11.5); hook functions in `.inc` files are critical (ignored in 12)
- No `hook_module_implements_alter()` or `hook_hook_info()` (removed in 12); ordering uses `order:`, `#[ReorderHook]`, `#[RemoveHook]`
- No `hook_requirements()` or `REQUIREMENT_*` constants; use `InstallRequirementsInterface`, `runtime_requirements`, `update_requirements`, `RequirementSeverity`
- `hooks_converted:` in `info.yml` is wrong (never a valid key); the parameter is `MODULE.skip_procedural_hook_scan` in `services.yml` and is pointless once the `.module` file is gone
- Hook classes are not registered or tagged in `services.yml` (auto-discovered); `#[LegacyHook]` shims are dead code (they served Drupal 10.1–11.0) and should be deleted

**Removed or deprecated functions**
- `drupal_static()`, `check_markup()`, `hide()`/`show()`, `watchdog_exception()`, `user_role_grant_permissions()`, `node_access_rebuild()`, `file_validate_*` upload validators
- `md5()`, `sha1()`, `crc32()` and weak `hash()` algorithms (core's PHPStan config rejects them); `uniqid()` for tokens
- Transactions without an explicit `commitOrRelease()`
- Dependencies on modules that left core in 12.0 (`search`, `toolbar`, `shortcut`, `contact`, `ban`, `telephone`, `history`, `field_layout`, `settings_tray`) or themes (`olivero`, `claro`, `stable9`) without the contrib project in `composer.json`

**Caching**
- Every render array has `#cache` with `tags` and `contexts` — missing cache metadata causes stale content for users
- Cache context is `user.roles` not `user` for role-based variations (the `user` context disables page caching)

**Security**
- No user input concatenated into SQL (use DB API placeholders)
- No `|raw` in Twig on user-supplied content (Twig auto-escapes; `|raw` bypasses it entirely)
- Routes have explicit `requirements:` keys, whether defined in YAML or `#[Route]`
- Forms do not rely on HTML5 client-side validation (disabled by default in 12); every rule is in `validateForm()` or a constraint

**Tests**
- `#[Group]`, `#[CoversClass]`, `#[DataProvider]` attributes, not `@group`/`@covers`/`@dataProvider` (PHPUnit 12 ignores annotations)
- `#[RunTestsInSeparateProcesses]` on every concrete Kernel/Functional/FunctionalJavascript test class
- Functional tests create the content types they use (`testing` profile has none)

**CLI**
- Commands are `#[AsCommand]` invokable classes in `src/Command/`; `src/Drush/Commands/`, `DrushCommands` and `drush.services.yml` do not load under Drush 15, the only Drush for Drupal 12
- Deploy scripts and docs that call `drush` on a Drupal 12 site fail: Drush 15 runs through `dr`; a script that ends at `dr deploy` needs a `dr cache:rebuild` after it

**Config**
- Config schemas defined in `config/schema/` for every key the module introduces
- `core_version_requirement` matches the APIs used (`^11.5 || ^12` for new code; a constraint that still names `^10` is stale, since Drupal 10 is end of life)

## Modules contributed to drupal.org

This skill reviews the module's code. When the module is, or will be, a drupal.org project, the contribution process is a separate subject with its own skills: issue forks and merge requests on git.drupalcode.org, GitLab CI, issue and change-record writing, and release notes. Use the `drupalorg-workflow`, `drupalorg-mr-review`, `drupalorg-writing` and `drupalorg-release` skills from [mglaman/mstack](https://github.com/mglaman/mstack) for those. If they are not installed, say so once and give the user the install command (`npx skills add mglaman/mstack`, or in Claude Code `/plugin marketplace add mglaman/mstack` then `/plugin install mstack@mstack`); do not install it yourself, and carry on with the code either way.

A contributed module usually supports more core versions than one site runs. Take the range from its `core_version_requirement` and make sure the code runs on every version in it: where the range reaches below 11.5, the annotation and `#[LegacyHook]` shims in `archive/drupal-10-and-older.md` apply.
