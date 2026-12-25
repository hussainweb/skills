# Major Version Upgrade Workflow

A repeatable workflow for upgrading Drupal from one major version to the next, written around Drupal 11 → 12. The phases are the same for every major; the Drupal 12 specifics are called out inline, and the full verified list of 12.0 changes is in `16-drupal-12-changes.md`. For a site still on Drupal 10 or older, read `archive/drupal-10-and-older.md` first: it has to reach 11 before any of the Drupal 12 steps apply.

Commands in Phases 1 and 2 run on Drupal 11 and are written for Drush 13 (`drush`). From the Composer update in Phase 3 onwards the site is on Drush 15, where the same commands run through core's `dr`. A site that moves to Drush 15 while still on 11.5 uses `dr` throughout (`dr ex:install` and `dr ex:uninstall` in place of `drush en` and `drush pmu`).

---

## Phase 1: Assess (on current major, latest minor)

**Goal:** Understand the scope of work before changing any code.

### 1.1 Update to the latest minor patch

The last minor of the current major is the bridge to the next. It contains all deprecation notices that tell you what will break. For Drupal 12 the bridge is **11.5**, and it is also the required minimum: the 12.0.0 release notes say a site must be on 11.5 or higher before it updates.

```bash
composer update "drupal/core-*" --with-all-dependencies
drush updatedb && drush cr
```

### 1.2 Check infrastructure requirements

Every major version raises minimum versions of PHP, database server, and Composer. Before touching code, verify that your hosting environment meets the target requirements. Check drupal.org release notes for the exact matrix.

| | Drupal 11.5 | Drupal 12 |
|---|---|---|
| PHP | 8.3+ | **8.5+** |
| Symfony / Twig | 7.4 / 3.31 | **8.2** / 3.31 |
| MySQL / MariaDB | 8.0 / 10.6 | 8.0 / **10.11** |
| PostgreSQL | 16 | **18** |
| SQLite | 3.45 | 3.45 |
| Drush | 13, or 15 | **15** (Drush 13 conflicts with core 12; commands run as `dr`, not `drush`) |
| PHPUnit (for test suites) | 11 | **12.5** |
| Windows production hosting | supported | not supported |

```bash
php -v                    # PHP version
mysql --version           # or mariadb, psql, sqlite3
composer --version        # Composer version
```

### 1.3 Run Upgrade Status

```bash
composer require --dev drupal/upgrade_status
drush en upgrade_status
```

Visit `/admin/reports/upgrade-status`. It reports on:
- **Custom modules and themes**: deprecated API usage, missing `core_version_requirement` declarations
- **Contrib modules**: whether a compatible release exists for the target version
- **Environment**: PHP version, database version, extension availability

Export the report. This is your work backlog.

### 1.4 Run static analysis

```bash
# Skip the require when drupal/core-dev is installed: it brings all three
composer require --dev mglaman/phpstan-drupal phpstan/phpstan-deprecation-rules phpstan/extension-installer
vendor/bin/phpstan analyse web/modules/custom web/themes/custom --level 2
```

For Drupal 12 add core's own rules to `phpstan.neon` so PHPUnit annotations and weak hashes are caught before the upgrade:

```neon
rules:
  - Drupal\PHPStan\Rules\TestClassClassMetadata
  - Drupal\PHPStan\Rules\TestClassMethodMetadata
```

Also grep for things static analysis does not see:

```bash
# Procedural hooks still outside src/Hook/
grep -rlE '^function [a-z0-9_]+_(form_alter|preprocess|node_|entity_|cron|theme|views_)' web/modules/custom web/themes/custom
# Hooks in include files (silently ignored in Drupal 12)
grep -rlE '^function [a-z0-9_]+_' web/modules/custom --include='*.inc'
# Removed meta hooks and legacy flags
grep -rnE 'hook_module_implements_alter|_module_implements_alter\(|_hook_info\(|hooks_converted' web/modules/custom web/themes/custom
# Test metadata still in annotations
grep -rlE '@(group|covers|dataProvider)' web/modules/custom/*/tests
# Dependencies on extensions that left core in 12
grep -rnE "^\s*- (drupal:)?(search|toolbar|shortcut|contact|ban|telephone|history|field_layout|settings_tray)$" web/modules/custom --include='*.info.yml'
grep -rnE "base theme: (olivero|claro|stable9)" web/themes/custom --include='*.info.yml'
```

### 1.5 Inventory contrib modules

For each contrib module:
1. Check drupal.org for a release compatible with the target version
2. If no release exists: check the issue queue for a compatibility patch, or identify an alternative module
3. Note any modules that were removed from core in the target version — they may be available as contrib

**Rule:** Do not upgrade until every enabled module has a compatible release or a tested patch. Contrib readiness is the most common blocker.

---

## Phase 2: Fix (still on current major)

**Goal:** Resolve all deprecations and compatibility issues while the site is still running on the current major. This is the safest time to make changes because the old APIs still work — you can test both old and new patterns side by side.

### 2.1 Run Drupal Rector

```bash
composer require --dev palantirnet/drupal-rector
```

Create `rector.php` at the project root:

```php
use DrupalRector\Set\Drupal12SetList;
use DrupalRector\Set\DrupalSetList;
use Rector\Config\RectorConfig;

return RectorConfig::configure()
    ->withPaths([
        __DIR__ . '/web/modules/custom',
        __DIR__ . '/web/themes/custom',
    ])
    ->withSets([
        // Deprecations removed in or before the target version.
        Drupal12SetList::DRUPAL_12,
    ]);
```

Keep the hook conversion in a second config file (for example `rector-hooks.php`, identical except that `withSets()` lists only `DrupalSetList::HOOK_CONVERT`) and run it as its own step with `--config rector-hooks.php`. It rewrites whole files and its output needs line-by-line review, so its diff should not be mixed with the mechanical deprecation fixes.

Before trusting "nothing to change", confirm that Drupal rules were loaded; a config that loads none also runs cleanly:

```bash
vendor/bin/rector list-rules --output-format=json | grep -c 'DrupalRector'
```

Rector covers deprecated function and method calls. The hook converter turns functions that carry a correct `Implements hook_NAME().` docblock into `#[Hook]` methods (background in the `.module` deprecation change record, drupal.org/node/3619765). Review the generated classes: injected services, ordering and `.inc` includes still need a human.

```bash
# Preview changes
vendor/bin/rector process --dry-run

# Apply changes
vendor/bin/rector process
```

Review every change. Rector handles the bulk of mechanical replacements but cannot fix:
- Complex logic or dynamic calls
- Twig template syntax
- Configuration or schema changes
- Custom plugin architecture decisions

### 2.2 Fix remaining deprecations manually

Work through the Upgrade Status report item by item. For each deprecation:
1. Read the `@deprecated` docblock — it names the replacement
2. If unclear, search the change records at `drupal.org/list-changes/drupal`
3. Replace the deprecated call with the recommended alternative
4. Run tests

### 2.3 Convert hooks, plugin managers and tests (Drupal 11 → 12)

These three areas are where Drupal 12 differs most from earlier majors, and all three can be finished on 11.5 with no behaviour change:

1. **Hooks.** Move every procedural hook into `#[Hook]` classes under `src/Hook/` (modules) or `THEME/src/Hook/` (themes), then delete the `.module` / `.theme` / `theme-settings.php` files. Replace `hook_module_implements_alter()` with `order:` / `#[ReorderHook]` / `#[RemoveHook]`, `hook_hook_info()` includes with hook classes, and `hook_requirements()` with `InstallRequirementsInterface` plus `runtime_requirements` / `update_requirements` hooks. Hooks that remain in `.inc` files do not run on 12. See `14-oop-hooks.md`.
2. **Plugin managers.** A custom `DefaultPluginManager` subclass that passes only an annotation class throws on 12; pass an attribute class, convert `src/Annotation/*` to `src/Attribute/*` and the plugin classes from `@Annotation` to `#[Attribute]`. See `03-plugins.md`.
3. **Tests.** Convert `@group`/`@covers`/`@dataProvider` to attributes, add `#[RunTestsInSeparateProcesses]` to every Kernel/Functional/FunctionalJavascript class, make data providers static, replace `SYMFONY_DEPRECATIONS_HELPER` with the `DeprecationHandler` extension in `phpunit.xml`, and add return types wherever a core interface is implemented. See `12-testing.md`.

Add `: void` to every method that overrides a core method which now declares it (a missing one is a fatal error on 12, and the test runner reports it as a deprecation on 11.5). Also sweep for the deprecated functions listed in `16-drupal-12-changes.md`; they still run on 12 and go in 13, so they are debt, not blockers (`drupal_static()`, `check_markup()`, `hide()`/`show()`, `user_role_grant_permissions()`, `node_access_rebuild()`, implicit transaction commits, weak hash functions).

### 2.4 Update `core_version_requirement`

In every custom module and theme `*.info.yml`, declare compatibility with both versions during the transition:

```yaml
core_version_requirement: ^11.5 || ^12
```

Pin the old-side minor to the oldest release that has every API the code uses (11.3 for OOP theme hooks, 11.4 for `#[Route]`, 11.5 for `#[HookDependsOnModule]`).

### 2.5 Custom CKEditor 5 plugins (if applicable)

Drupal 12 deprecates CKEditor 5 DLL builds (and `CKEditor5.dll()`) in favour of UMD builds; they still load on 12 and are removed in 13. Custom CKEditor 5 plugins built against the DLL manifest keep working through the upgrade, so this is not a blocker: schedule the rebuild after the upgrade, before Drupal 13.

### 2.6 Migrate themes (if applicable)

If the target version removes themes your site depends on (base themes or admin themes), migrate while still on the current major. **Drupal 12 removes Olivero, Claro and Stable 9** and ships Default Admin (`default_admin`) as the default admin and front-end theme.

**If using a removed base theme (Olivero, Claro, Stable 9):**
- Option A: Require the contrib version of the removed theme before the core update (`composer require drupal/olivero`, `drupal/claro`, `drupal/stable9`). Short-term bridge; the contrib copies are maintained but no longer evolve with core.
- Option B: Generate a standalone theme using Starterkit and port your customisations:
  ```bash
  vendor/bin/dr generate-theme my_theme --path themes/custom
  ```
- Admin sub-themes of Claro: evaluate rebasing on `default_admin`; its templates and CSS variables differ from Claro's, so this is a redesign task, not a rename.

**Convert theme hooks** to `THEME/src/Hook/` classes (11.3+) and delete `.theme` and `theme-settings.php` (deprecated 11.5). Rename any `includes/*.php` hook files first: on 12 they are ignored outright.

**Check Twig templates** for syntax that was already removed in Twig 3 (`{% filter %}` → `{% apply %}`, `spaceless` tag, `sameas`). Drupal 12 stays on Twig 3, so this is a leftover-debt check, not a new migration.

**Check `libraries-override` / `libraries-extend`** for `olivero/*`, `claro/*`, `stable9/*`, `bartik/*` references; they fail silently when the theme is gone.

### 2.7 Uninstall or replace removed core modules

If the target version removes core modules your site uses, either:
- **Uninstall** them while still on the current major if no longer needed: `drush pmu module_name`
- **Require the contrib replacement** before upgrading: `composer require drupal/module_name`, keep it installed, then update core

Never uninstall a removed module *after* the core update: its code is gone, so the uninstall hooks cannot run and its config is orphaned.

For Drupal 12 the list is `ban`, `contact`, `field_layout`, `history`, `search`, `settings_tray`, `shortcut`, `telephone`, `toolbar` (contrib available), `text_with_summary` (field type, contrib), and `migrate_drupal` + `migrate_drupal_ui` (no replacement; finish any Drupal 6/7 migration on 11 first). Toolbar users move to the core Navigation module. The Upgrade Status report confirms which of these a given site actually has installed.

### 2.8 Update contrib modules

Update all contrib to versions compatible with the target major:

```bash
composer update drupal/* --with-all-dependencies
drush updatedb && drush cr
```

### 2.9 Run tests

Run your full test suite on the current major after all fixes:

```bash
# PHPUnit
vendor/bin/phpunit --configuration web/core/phpunit.xml.dist web/modules/custom

# Functional / end-to-end
# (Nightwatch, Cypress, Playwright — whatever the project uses)
```

All tests must pass before proceeding to Phase 3. Browser tests that depended on HTML5 client-side validation blocking a submit will start failing on Drupal 12 (validation is off by default); fix them now by asserting on Drupal's server-side messages.

---

## Phase 3: Upgrade (move to next major)

**Goal:** Switch the codebase to the new major version. If Phases 1 and 2 were thorough, this should be uneventful.

### 3.1 Back up everything

```bash
# Database
drush sql:dump --gzip > /path/to/backup-pre-upgrade.sql.gz

# Files
tar -czf /path/to/files-backup.tar.gz web/sites/default/files/

# Code is in Git — ensure everything is committed
git status
```

### 3.2 Update Composer dependencies

```bash
# Allow the Composer plugins core 11.4+ relies on (one-time)
composer config allow-plugins.symfony/runtime true
composer config platform.php 8.5.0

composer require \
  drupal/core-recommended:^12 \
  drupal/core-composer-scaffold:^12 \
  drupal/core-project-message:^12 \
  --no-update

# If drupal/core is listed explicitly, drop it; core-recommended pulls it in:
composer remove drupal/core --no-update

# If the project runs tests:
composer require drupal/core-dev:^12 --dev --no-update
# Packaged core 12 has no core/tests, so on machines that run tests also set
# (see 12-testing.md): composer config --global preferred-install.drupal/core source

# Drush 15 is the only Drush for Drupal 12 (it also runs on 11.5)
composer require drush/drush:^15 --no-update

# Execute the update
composer update --dry-run
composer update
```

If Composer reports dependency conflicts:
```bash
# Diagnose what is blocking:
composer why-not drupal/core:^12

# Reset every direct constraint to "whatever resolves" and retry (last resort):
composer show --no-dev --direct --name-only | xargs composer require --no-update
```

Use `mglaman/composer-drupal-lenient` for contrib that works with a patch but has not tagged a compatible release; list each package explicitly instead of allowing all.

Check the PHP version before blaming a package: on PHP 8.4 Composer cannot resolve core 12 and does not say why. Which modules have no Drupal 12 release yet, the bugs open against 11.5 and 12.0, and what early upgrades ran into are in `22-drupal-12-field-notes.md`; read it before estimating an upgrade.

### 3.3 Run database updates

From here on the site runs Drush 15, whose commands go through core's `dr`. The `drush` executable now only prints a pointer to `dr` and exits with an error, so update deploy scripts, CI jobs and cron entries in the same change.

```bash
vendor/bin/dr updatedb
vendor/bin/dr cache:rebuild
```

Module commands in `src/Drush/Commands/` do not load under Drush 15; port them to `src/Command/` (see `13-deployment.md`). Site aliases, `sql:sync` and `rsync` are not in Drush 15.0.0; replace them with SSH and `dr sql:dump`. Scripts also need `--no-interaction` where they passed `--yes`/`-y`, and a replacement for `drush site:install --existing-config`, which has no equivalent in `dr install`.

### 3.4 Export and review configuration

```bash
vendor/bin/dr config:export
git diff config/
```

Review any config changes introduced by core update hooks. Clean up orphaned configuration from removed modules:

```bash
# If a removed module left stale config:
vendor/bin/dr config:delete module_name.settings
```

Drupal 12 specifics to check in the diff: `system.theme` (if it pointed at Olivero/Claro and the contrib copies are not installed), `core.extension` (removed modules must be absent), and `robots.txt` (the `/search?` rules added in 11.4 are gone from the scaffolded file in 12; keep them by hand if the contrib Search module stays).

### 3.5 Smoke test

Verify critical functionality:
- [ ] Site loads (no white screen)
- [ ] Admin login works
- [ ] Content creation and editing
- [ ] Views and listings render correctly
- [ ] Custom forms submit without errors
- [ ] Search returns results
- [ ] REST / JSON:API endpoints respond
- [ ] Cron runs successfully
- [ ] File and media uploads work
- [ ] Email sending works
- [ ] Error log is clean (`/admin/reports/dblog` or syslog)
- [ ] (12.0) Users can still log in: argon2id is now the default hash, bcrypt hashes are rehashed on login; if PHP lacks argon2, set `password.algorithm: 2y`
- [ ] (12.0) Forms behave with HTML5 validation off; nothing relied on the browser blocking a submit
- [ ] (12.0) Admin UI renders in Default Admin (or contrib Claro) and the navigation works without Toolbar
- [ ] (12.0) Deploy scripts, CI and cron call `dr`, not `drush`

---

## Phase 4: Deploy to production

**Goal:** Apply the same upgrade to production with minimal downtime.

### 4.1 Pre-deployment

- [ ] Schedule a maintenance window
- [ ] Notify stakeholders
- [ ] Ensure the staging upgrade has been fully tested
- [ ] Take a fresh production database backup

### 4.2 Deployment sequence

```bash
# Production still runs the old code here: Drupal 11 with Drush 13.
# Enable maintenance mode
drush state:set system.maintenance_mode 1 --input-format=integer
drush cr

# Back up database
drush sql:dump --gzip > /path/to/prod-backup-pre-upgrade.sql.gz

# Deploy code (git pull, rsync, or CI/CD pipeline)
# ...

# Install Composer dependencies from lock file
composer install --no-dev

# The new code is Drupal 12 with Drush 15: commands run through dr.
vendor/bin/dr updatedb
vendor/bin/dr config:import
vendor/bin/dr cache:rebuild

# Disable maintenance mode
vendor/bin/dr maint:disable
```

Or replace the `updatedb` + `config:import` steps with `vendor/bin/dr deploy`, and keep the separate `vendor/bin/dr cache:rebuild` after it: `dr deploy` flushes caches in-process, which is not a full rebuild and can leave stale caches behind, especially for modules the config import just uninstalled. The upgrade to 12 uninstalls or replaces several, so do not skip it.

### 4.3 Post-deployment

- [ ] Run the smoke test checklist from Phase 3
- [ ] Monitor error logs for the first 24 hours
- [ ] Keep the pre-upgrade database backup for at least 2 weeks

---

## Rollback Plan

If the upgrade fails in production:

```bash
# Restore the code to the previous version first, so the CLI matches it
git checkout tags/pre-upgrade-tag
composer install --no-dev

# Restore the database (Drupal 11 code again, so this is Drush 13)
drush sql:drop
gunzip -c /path/to/prod-backup-pre-upgrade.sql.gz | drush sql:cli

# Clear caches
drush cr
```

**Rule:** Always tag the codebase before deploying a major upgrade so you have a clean rollback point.

---

## Ongoing: Prevent Upgrade Debt

After a successful upgrade, establish habits that make the next major upgrade trivial:

1. **Fix deprecations as they appear** in minor updates — don't defer them
2. **Run PHPStan in CI** with deprecation rules enabled — catch new deprecations automatically; fail the PHPUnit run on deprecations triggered by your own code through the `DeprecationHandler` extension
3. **Keep contrib current** — modules that track Drupal minor releases are always ready for the next major
4. **Track dependency lifecycles** — know when Symfony, PHP, and your database reach EOL
5. **Run `upgrade_status` quarterly** — even mid-cycle, it shows how close you are to readiness for the next major

---

## Common Post-Upgrade Issues

| Symptom | Likely cause | Fix |
|---|---|---|
| White screen | PHP version mismatch or missing class | Check PHP error log; verify PHP version meets target requirements |
| "Class not found" | Deprecated class removed in new major | Search change records for the class name; replace with successor |
| Config schema errors | Orphaned config from removed module | `dr config:delete module_name.settings` |
| 500s seconds after `dr deploy` reports success, e.g. `PluginException: ... instance class ... does not exist` for a module it just uninstalled | `dr deploy` flushes caches in-process instead of running `cache:rebuild` | Run `vendor/bin/dr cache:rebuild` as its own step after every `dr deploy` |
| `drush: Instead of calling drush, call dr` and a failed deploy | Drush 15 has no `drush` command | Replace `drush` with `vendor/bin/dr` in scripts; write command names in full |
| A custom `drush` command is missing | It lives in `src/Drush/Commands/`, which Drush 15 does not read | Port it to an `#[AsCommand]` class in `src/Command/` |
| Fatal: declaration must be compatible with `...: void` | A core method gained a native `void` return type | Add `: void` to the override |
| Twig errors | Deprecated syntax in templates | Check for `{% filter %}` (use `{% apply %}`), `spaceless` tag, `sameas` |
| Composer conflicts | Contrib module pinning old core dependency | `composer why-not drupal/core:^12` to diagnose |
| `Call to undefined method ...\Request::get()` | Symfony 8 removed `Request::get()` | Read from `->query`, `->request` or `->attributes` |
| PHPUnit: `Cannot open bootstrap script "core/tests/bootstrap.php"` | Packaged core 12 has no `core/tests` | Install core from source where tests run; see `12-testing.md` |
| `composer require drupal/search` (or `toolbar`, `shortcut`, `settings_tray`) downloads nothing on 11.5 | Core 11.5 still `replace`s those packages | Require them in the same change that moves core to `^12` |
| Admin pages have no body after leaving Gin | The new admin theme has no main content block placed | Recreate block placements for `default_admin`; see `22-drupal-12-field-notes.md` |
| Missing module | Core module moved to contrib | `composer require drupal/module_name` |
| Hook silently stopped firing | Hook lives in an `.inc` file, or `hook_module_implements_alter()` was doing the ordering | Move into a `#[Hook]` class; use `order:` / `#[ReorderHook]` |
| "Class ... does not exist" for a theme function | `.theme` include renamed or hook class namespace wrong | Hook classes must be in `Drupal\THEME\Hook`; includes must be `.theme`/`.inc` (11.x) or converted (12) |
| `InvalidArgumentException: ... only supports annotation-based discovery` | A custom plugin manager passes an annotation class and no attribute class | Add `src/Attribute/*` and pass it as the fifth constructor argument |
| Test suite runs zero tests or ignores groups | Annotation-only test metadata under PHPUnit 12 | Convert to `#[Group]`, `#[CoversClass]`, `#[DataProvider]` |
| `composer install` fails on a plugin | `symfony/runtime` not in `allow-plugins` | `composer config allow-plugins.symfony/runtime true` |
| Front-end theme is Stark after update | Olivero removed, contrib copy not installed | `composer require drupal/olivero` then re-enable, or switch to a Starterkit theme |
