# Drupal 12 in the Field: What Sites Hit After Release

**As of 25 December 2026**, two weeks after 12.0.0. This file is the perishable one: contrib catches up, bugs get fixed, hosts add versions. Check a row against the linked issue or the package's current release before acting on it, and prefer a newer source where one disagrees.

Sources are core and contrib issue queues, package metadata, and the upgrade work that distribution and tool maintainers published (Varbase, DXPR CMS, DrevOps, DDEV, Lando, Pantheon). Few site owners have written up an 11 → 12 upgrade yet, so this is weighted to people who upgrade early for a living. Issue numbers are `drupal.org/node/<number>` unless a project is named.

## Where Adoption Stands

- **Most sites are waiting, and contrib is the reason.** Surveys of composer metadata put stable Drupal 12 releases at roughly 40–45% of popular modules, behind where Drupal 11 was at the same age. One distribution tested 12.0.1 and kept new builds on 11.5.
- **12.0 has no features 11.5 lacks.** The case for moving now is support dates and PHP 8.5, not functionality. Staying on 11.5 until the site's contrib is ready is a sound plan: 11.5 has security support to August 2027 and Drupal 11 to December 2028.
- **12.0.1 and 11.5.1 are security releases.** Do not target 12.0.0 or 11.5.0.
- **Drupal CMS has no release on Drupal 12** (`drupal/cms` 2.3.2 requires core `^11.5`).

## Contrib

**A declared `^12` is not proof that a module works.** Smart Date 4.3.1 declares it and crashes on content save; Devel 5.5.0 declares it and cannot be installed beside `core-recommended` 12.0.1 (fixed in 5.6.0). Install the module on a Drupal 12 copy of the site and exercise it.

Widely used projects with **no stable release for 12** at this date:

| State | Projects |
|---|---|
| No release or branch declares `^12` | `webform`, `gin`, `gin_toolbar`, `config_split`, `config_ignore`, `facets`, `views_bulk_operations`, `scheduler`, `honeypot`, `symfony_mailer`, `menu_block`, `focal_point`, `image_widget_crop`, `layout_paragraphs`, `editor_advanced_link`, `automatic_updates` |
| Dev branch only | `paragraphs`, `search_api_solr`, `simple_sitemap`, `commerce`, `smart_trim`, `rabbit_hole` |
| Beta or RC only | `field_group`, `twig_tweak`, `address`, `redis`, `klaro`, `tmgmt` |

Three failures account for most contrib fatals. They are worth grepping custom code for too:

| Symptom | Cause | Fix |
|---|---|---|
| `Call to undefined method Symfony\Component\HttpFoundation\Request::get()` | Symfony 8 removed `Request::get()` | Read from the bag that holds the value: `$request->query->get()`, `$request->request->get()` or `$request->attributes->get()` |
| `InvalidArgumentException` from a plugin manager on a status or admin page | The manager offers only an annotation class | See `03-plugins.md`; for contrib, a patch or a newer release |
| `Unknown named parameter` from a validation constraint | The constraint plugin has no constructor that takes named arguments | Add one; PHPStan does not report this (phpstan-drupal #1075) |

**Lenient installs.** `mglaman/composer-drupal-lenient` 2.x lets Composer install a module that has not declared `^12`. Since 2.0.1 its `allow-all` setting also marks every extension compatible at runtime; set `extra.drupal-lenient.runtime-compatibility` to `false` (2.0.2) to keep Drupal's own check. A module forced in this way is the one case where a legacy `hook_requirements()` in `.install` is not loaded during updates (3646261). Prefer an explicit allow-list over `allow-all`, and track each entry as work to remove.

## Before the Upgrade, on 11.5

| Problem | Detail | What to do |
|---|---|---|
| Contrib Search, Settings Tray, Shortcut and Toolbar will not install on 11.5 | Core 11.5's `composer.json` still `replace`s them, so `composer require drupal/search` changes `composer.json` and downloads nothing (3647020, open) | Keep using the core copies on 11.5. Require the contrib packages, with an explicit constraint, in the same Composer change that moves core to `^12`. Contact is not affected |
| Enabling some modules fails with `LogicException: The database connection is not serializable` | Regression in 11.5.0, also in 12.0 (3646074, open) | Check the issue for a patch; reproduced with `jsonapi_extras` |
| `non-existent service "user.toolbar_link_builder"` breaks cache rebuild and updates | 11.5 renamed the service to `toolbar.user_link_builder` without a deprecation (3645788) | Update the contrib module that references it (`login_destination` at this date) |
| JavaScript translations disappear on multilingual sites with aggregation on | `assets://languages/*.js` cannot be read; partially fixed in 11.5.0 (3646906, open) | A cache rebuild restores them for a while; watch the issue |
| `TypeError` in `CacheCollector::fingerprint()` with APCu | Since 11.5 (3649226, in review) | Watch the issue before enabling APCu-backed collectors |

Start from **11.5**, not 11.3 or 11.4: the contrib copies of removed core modules require `^11.5`, and 12.0 warns a site that starts lower.

## During the Upgrade

- **Check PHP first.** On PHP 8.4 Composer fails to resolve core 12 without saying that PHP is the reason.
- **Text with summary.** Require `drupal/text_with_summary` and run the updates; the update enables it. Do not enable it by hand between the Composer change and `updatedb`. 12.0.0 fixed the false "Missing text_with_summary field type" error (3645568).
- **Config changes after `updatedb`.** The 12.0 updates rewrite config, for example sorted `allowed_html` in text formats and removed Navigation settings. Export and commit after updating, and expect a diff that nobody wrote by hand.
- **`.info.yml` files of submodules** need `^12` as well as the parent's.
- **A core patch that touches test files stops applying**, because packaged core has no `core/tests`. Strip the test hunks from the patch.

## Gin to Default Admin

Gin has no Drupal 12 release, and Gin Toolbar 3.0.4 crashes on 12. Three teams that upgraded early all moved to core's `default_admin`. It is a theme switch with side effects, not an in-place upgrade:

- Keep `drupal/gin` in `composer.json` until the uninstall has been deployed everywhere, then remove the package in a later change.
- Recreate the block placements for the new theme. Without the main content block, admin pages render with no body.
- Sticky action buttons are no longer a theme setting; set `$settings['core_admin_theme_use_sticky_action_buttons']` in `settings.php`.
- Library overrides and alters that target `gin/...` stop applying, with no error.
- Front-end CSS keyed to Gin Toolbar's body classes breaks (a sticky header overlapping Navigation is the usual sign). Target `html[data-admin-toolbar]` instead.
- The Delete action moves off the edit form's top bar; tell editors.

Known Default Admin and Navigation bugs: the top bar covers page content in Firefox and Safari (fixed after 12.0.1, 3648629); CKEditor 5 and tooltips ignore dark mode (3637273, 3634547); the Views UI Save and Cancel buttons can disappear after Gin is disabled (3649252).

## Tooling

| Tool | Version at this date | Watch for |
|---|---|---|
| Drush | 15.0.1 | See `13-deployment.md`. Composer may need `chi-teck/drupal-code-generator:4.x-dev` beside it on Drupal 12, because the stable 4.2 requires Symfony Console 7 |
| `upgrade_status` | 5.1.0 | 5.1 added an audit of `drush` against `dr` and lists the Drush commands that stop working on 12. 5.0 suggested Drush 14, which was never released |
| `palantirnet/drupal-rector` | 1.3.1 | Use 1.3.1 or later: the hook conversion in 1.3.0 wrote invalid `services.yml` and removed functions still called by name. More fixes are merged and unreleased. Do not pass `symfony: true` to `withComposerBased()`; it applies Symfony rules Drupal rejects. Review every hook conversion diff |
| `mglaman/phpstan-drupal` | 2.5.0 | Does not report deprecated magic properties such as `$entity->original`, or constraints without a named-argument constructor |
| `drupal/coder` | 9.0.1 | Does not understand the pipe operator or property hooks yet, so `^12`-only code using them fails phpcs |

## Hosting and Local Development

| Platform | Drupal 12 / PHP 8.5 | Caveat |
|---|---|---|
| DDEV 1.25.6 | `drupal12` project type, `ddev dr` | `DRUPAL_URI` is set only in a later release; until then `dr user:login` prints `http://localhost` links. Pass `--url` |
| Lando | PHP 8.5 available | No Drupal 12 recipe yet |
| Pantheon | Drupal 12 upstream on PHP 8.5 | Use the web installer in place of `dr install`; Autopilot support is partial |
| Acquia Cloud | PHP 8.5 offered | Its Drush page names Drush 14 for Drupal 12; the release is Drush 15 |
| Upsun / Platform.sh | PHP 8.5, MariaDB 10.11+, PostgreSQL 18 | None found |
| Official `drupal` Docker image | `12` tags on PHP 8.5 | Ships without APCu or Redis extensions, as before |
| Nixpacks (Coolify's default build pack) | **No PHP 8.5**; the project is in maintenance | Build Drupal 12 from a Dockerfile, or check whether Railpack offers 8.5 |

## Open Data-Integrity Bugs

Read these before a production upgrade of a site with custom entity schemas:

- A base-field schema update can delete values in past revisions (3647292; fixed on 12.0.x after 12.0.1, 11.x port pending).
- Two fields whose column names collide load each other's values, for example a date range `field_foo` and a string `field_foo_end` (3647575, in review).

## Nothing Reported

No upgrade problems have surfaced for argon2id password hashing, HTML5 validation by default, OOP hook conversion, htmx 4 or jQuery 4, or PHP 8.5 itself beyond minor deprecations. Absence of reports this early is weak evidence; test them anyway.
