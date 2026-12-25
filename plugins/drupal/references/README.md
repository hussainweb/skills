# Drupal Development References

These references define the team standards for **Drupal 11 and 12** development. One copy serves all four skills in this plugin (`drupal-new-module`, `drupal-review`, `drupal-theme-review`, `drupal-upgrade`). Use these files as a checklist during code writing, review, and architecture decisions.

> **Drupal 12.0** (released 11 December 2026): PHP 8.5 · Symfony 8.2 · Twig 3 · PHPUnit 12.5 · Drush 15, run as `dr`
>
> **Drupal 11.5** (released 10 December 2026, the required step before 12): PHP 8.3+ · Symfony 7.4 · Twig 3 · PHPUnit 11.5 · Drush 13 or 15
>
> Code written today declares `core_version_requirement: ^11.5 || ^12` and must run on both, which means PHP 8.3 syntax unless it is `^12` only. Drupal 10 and older are end of life; what was specific to them is in `archive/`.

---

## Files

| File | Topics |
|---|---|
| [01-module-architecture.md](01-module-architecture.md) | Module structure, requirements, PSR-4, naming, YAML files, what Drupal 12 removed |
| [02-services-dependency-injection.md](02-services-dependency-injection.md) | Services, DI patterns, autowiring, tagged services |
| [03-plugins.md](03-plugins.md) | Plugin types, attributes, custom plugin managers |
| [04-entities.md](04-entities.md) | Content/config entities, CRUD, access, field definitions, bundle classes |
| [05-routing-access.md](05-routing-access.md) | Routes (YAML and `#[Route]` attributes), controllers, access control, redirects |
| [06-forms.md](06-forms.md) | Form API, AJAX, validation, States API, file uploads |
| [07-database.md](07-database.md) | Database API, schema definition objects, transactions, update hooks |
| [08-configuration.md](08-configuration.md) | Config API, State, UserData, TempStore |
| [09-caching.md](09-caching.md) | Tags, contexts, max-age, lazy builders, memory cache |
| [10-security.md](10-security.md) | XSS, SQL injection, CSRF, access, file safety, hashing |
| [11-theming.md](11-theming.md) | Theme structure, Twig, libraries, JS behaviors, SDC, OOP theme hooks |
| [12-testing.md](12-testing.md) | PHPUnit 12 attributes, Unit, Kernel, Functional, FunctionalJavascript tests |
| [13-deployment.md](13-deployment.md) | Config splits, `dr` CLI, Drush 15 and 13, environments, Composer, Recipes |
| [14-oop-hooks.md](14-oop-hooks.md) | OOP `#[Hook]` system, ordering, requirements hooks, `.module` deprecation, themes |
| [15-modern-php.md](15-modern-php.md) | PHP 8.1–8.5 features: readonly, enums, match, property hooks, `#[Deprecated]`; which need `^12`-only code |
| [16-drupal-12-changes.md](16-drupal-12-changes.md) | Release and support dates, platform per version, everything deprecated in 11.x and removed or changed in 12.0, with change records |
| [17-views-jsonapi-htmx.md](17-views-jsonapi-htmx.md) | Views relationships and caching, JSON:API filter access, the native HTMX builder and how it differs between 11.5 and 12 |
| [20-upgrade-philosophy.md](20-upgrade-philosophy.md) | How majors work, schema versions, `core_version_requirement`, the upgrade tools |
| [21-upgrade-workflow.md](21-upgrade-workflow.md) | The 11 → 12 upgrade in four phases: assess, fix, upgrade, deploy; rollback; common post-upgrade issues |
| [22-drupal-12-field-notes.md](22-drupal-12-field-notes.md) | Dated notes on Drupal 12 adoption: contrib without a release, open bugs in 11.5 and 12.0, leaving Gin, tooling and hosting caveats |
| [theme/](theme/) | Deeper theme review files: `01-twig`, `02-preprocess`, `03-libraries`, `04-javascript`, `05-sdc`, `06-theme-config`, `07-accessibility`, `08-responsive-images` |
| [archive/drupal-10-and-older.md](archive/drupal-10-and-older.md) | Not for new code: getting a Drupal 10 or older site to 11, and the leftovers (`#[LegacyHook]`, annotations, `^10` constraints) |

---

## Quick-Reference: The Most Critical Standards

### Architecture
- **Never put business logic in a theme.** If removing the theme breaks a feature, it belongs in a module.
- **Prefer site building over custom code.** Core → contrib → custom, in that order.
- **Custom code only for unique business logic** or third-party integrations that contrib cannot handle.
- **No `.module`, `.theme` or `.profile` files in new code.** They are deprecated in 11.5 and stop loading in 13.

### PHP / OOP
- **Never use `\Drupal::` static calls inside classes.** Hook classes, controllers, forms, plugins and services all get constructor injection.
- **Always provide an interface for entity types.** Enables mocking and documents the contract.
- **Controllers are thin.** They orchestrate services and return render arrays; no business logic.
- **Always define config schemas** in `config/schema/` for every config key you introduce.
- **Use PHP native `#[Attribute]` classes, not Doctrine `@Annotation` docblocks.** Plugins, entities, hooks, routes, commands and tests all use attributes. On Drupal 12 a plugin manager that offers only an annotation class throws; annotation discovery is removed in 13.
- **Use constructor property promotion with `private readonly`** for all injected services.
- **Implement every hook as an `#[Hook]` method in `src/Hook/`.** Procedural hooks are legacy; `hook_hook_info()` and `hook_module_implements_alter()` no longer exist in 12.
- **Full type declarations everywhere.** Core methods declare `: void` natively in 12, so an override without it is a fatal error.

### Security
- **Never concatenate user input into SQL.** Always use DB API placeholders or the query builder.
- **Never use `|raw` in Twig on user-supplied content.** Twig auto-escapes by default; trust it.
- **Routes must have a `requirements:` key.** Without it access is denied; never use `_access: 'TRUE'` carelessly on sensitive routes.
- **Add `_csrf_token: 'TRUE'` to any state-changing GET route** (callback routes, delete links).
- **No `md5()`, `sha1()`, `crc32()`.** Use `hash('xxh3', ...)` for fingerprints and `Crypt::hashBase64()` / `Crypt::hmacBase64()` for anything security-relevant.

### Caching
- **Every render array needs correct `#cache` metadata.** Missing tags/contexts cause stale content.
- **Use `|without()` instead of omitting fields in Twig.** It preserves cache metadata bubbling.
- **Prefer `user.roles` over `user` as a cache context.** The `user` context is high-cardinality and effectively disables page caching.
- **No `drupal_static()`.** Use the `memory` cache bin or a property on the service.

### Theming
- **Never call `document.ready` or jQuery `$()` directly.** Use `Drupal.behaviors` with `once()`.
- **Theme hooks live in `THEME/src/Hook/`**, including `form_system_theme_settings_alter` (replaces `theme-settings.php`).
- **Use Twig debug mode** (`twig.config.debug: true`) to find template names and suggestion candidates.
- **Pass data from PHP to templates via preprocess**, not via direct template PHP logic.
- **Olivero and Claro are contrib in Drupal 12.** New sites use `default_admin` and a Starterkit-generated theme.

### Config Management
- **Remove `uuid` before placing exported YAML in `config/install/`.** UUIDs are site-specific.
- **Version all config YAML in Git.** Config is code.
- **"Code up, content down."** Promote code to production; pull the production database down to dev.

### Testing
- **PHPUnit 12 only reads attributes.** `#[Group]`, `#[CoversClass]`, `#[DataProvider]`; `@group` docblocks are ignored.
- **Every Kernel, Functional and FunctionalJavascript test class carries `#[RunTestsInSeparateProcesses]`.**

### Deployment
- Standard post-deploy sequence: `dr deploy` on Drupal 12 (Drush 15), `drush deploy` on Drupal 11 (Drush 13); both run database updates and config import, but only `drush deploy` does a full cache rebuild, so follow `dr deploy` with `dr cache:rebuild`
- **CLI commands are `#[AsCommand]` classes in `src/Command/`.** Drush 15 reads nothing else and has no `drush` executable.
- **Disable on production:** `views_ui`, `devel`, `dblog`. Use `syslog` instead of `dblog`.
- **Always back up the database before any production deployment.**
