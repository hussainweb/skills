# Archive: Drupal 10 and Older

These skills target Drupal 11 and 12. Everything specific to Drupal 10 or earlier was moved here so the main references stay free of it. Read this file only when:

- the site in front of you still runs Drupal 10 or older and has to be brought to a supported version;
- you are reviewing contrib code that still declares support for Drupal 10;
- you meet one of the leftovers below in a Drupal 11 or 12 codebase and need to know what it was for.

Nothing here is a pattern to write in new code.

## Support Status

| Version | Status |
|---|---|
| Drupal 7 | End of life since 5 January 2025 |
| Drupal 8, 9 | End of life (November 2021, November 2023) |
| Drupal 10 | End of life since 11 December 2026, the day Drupal 12.0.0 was released. 10.6 was its last minor |

An unsupported major receives no security releases. The advice for any site on one of these is the same: get to Drupal 11, then follow `21-upgrade-workflow.md` to 12.

## Getting a Drupal 10 Site to 11

The four phases in `21-upgrade-workflow.md` apply unchanged; only the specifics differ. Majors cannot be skipped: go 10 → 11 → 12, and stop on 11.5 long enough to do the Drupal 12 preparation there.

1. Update to the last Drupal 10 minor (10.6) first. It carries every deprecation notice for 11.
2. Meet the Drupal 11 platform: PHP 8.3, MySQL 8.0 or MariaDB 10.6, PostgreSQL 16, SQLite 3.45, Composer 2.7, Drush 13.
3. Run Upgrade Status and Drupal Rector (`palantirnet/drupal-rector`) with its Drupal 10 and Drupal 11 set lists (`Drupal10SetList`, `Drupal11SetList`).
4. Deal with what 10.0 and 11.0 removed (below) while still on 10.
5. `composer require drupal/core-recommended:^11 ...`, `drush updatedb`, then carry on to 11.5 and the Drupal 12 work.

Since the site has to pass through 11.5 anyway, do the OOP hook, attribute and PHPUnit conversions there, once, straight to the Drupal 12 form. Do not stop at a Drupal 10-compatible half-way form.

### Extensions Removed in 10.0 and 11.0

| Removed in | Modules | Themes |
|---|---|---|
| 10.0 | `aggregator`, `ckeditor` (CKEditor 4), `color`, `hal`, `quickedit`, `rdf` | Bartik, Seven, Classy, Stable |
| 11.0 | `actions_ui`, `book`, `forum`, `statistics`, `tour`, `tracker` | |

All of them have contrib projects of the same name. As with the Drupal 12 removals: require the contrib copy or uninstall *before* the core update, never after.

- **CKEditor 4.** Removed in 10.0. Move text formats to CKEditor 5 while still on a version that ships both; custom CKEditor 4 plugins have to be rewritten for the CKEditor 5 API.
- **Classy and Stable as base themes.** Either require the contrib copies as a bridge, or generate a standalone theme with Starterkit and port the customisations. Starterkit is the only choice worth new effort.
- **Twig 2 syntax.** Drupal 10 moved to Twig 3, which dropped `{% filter %}` (use `{% apply %}`), `{% spaceless %}` (use the `|spaceless` filter or nothing), and the `sameas` and `divisibleby` tests (`same as`, `divisible by`).

### Drupal 7 and Older

There is no in-place update from Drupal 7; content is migrated with the Migrate API. `migrate_drupal` and `migrate_drupal_ui` were removed from core in 12.0 with no replacement, so a Drupal 6 or 7 migration has to target Drupal 11 and be finished there before the site moves to 12.

## Leftovers You May Still Find

### `#[LegacyHook]` Shims

Contrib that supported Drupal 10.1–11.0 alongside 11.1+ kept a procedural function that delegated to the hook class. On 11.1+ the function is skipped; on older cores it is the implementation.

```php
// my_module.module
use Drupal\Core\Hook\Attribute\LegacyHook;
use Drupal\my_module\Hook\MyModuleHooks;

#[LegacyHook]
function my_module_node_presave(NodeInterface $node): void {
  \Drupal::service(MyModuleHooks::class)->nodePresave($node);
}
```

Drupal 10 did not auto-register hook classes, so these modules also listed the class in `services.yml`:

```yaml
services:
  Drupal\my_module\Hook\MyModuleHooks:
    autowire: true
```

Now that Drupal 10 is end of life, treat both as dead code: delete the shims, the `services.yml` entry and then the `.module` file, and raise `core_version_requirement`. While such a `.module` file still exists, `#[ExtensionFileIsConverted]` on its first function silences the 11.5 deprecation and `MODULE.skip_procedural_hook_scan: true` skips scanning it (see `14-oop-hooks.md`).

### Annotation Class Passed Next to the Attribute Class

Core plugin types gained attribute classes in 10.2. A plugin manager that had to serve both annotated and attributed plugins passed both classes to `DefaultPluginManager::__construct()`: the attribute class fifth, the annotation class sixth. Drupal 12 throws when only an annotation class is passed and still accepts one beside the attribute class; annotation discovery goes away in 13. In code that targets 11 and 12 only, drop the annotation class and `src/Annotation/`.

### `core_version_requirement` That Still Names 10

`^10 || ^11`, `^10.3 || ^11` and similar constraints say the code runs on a release that no longer exists in supported form. They are wrong outright when the code uses `src/Hook/` classes without `#[LegacyHook]` shims (hooks never fire on 10), `#[Route]` attributes, or any other 11.x API. Replace with `^11.5 || ^12`, or the lowest 11.x minor the code needs.

### PHPUnit Annotations

Drupal 10 ran PHPUnit 9 and 10, where `@group`, `@covers` and `@dataProvider` docblocks were the norm. Attributes have been supported since 10.3 / 11.0; PHPUnit 12 (Drupal 12) reads nothing else. See `12-testing.md`.

### Older PHP Style

Separate property declarations assigned in the constructor, untyped parameters, `array()` and Doctrine annotations date from Drupal 8 and 9 on PHP 7. See `15-modern-php.md` for what replaces each.
