# Deployment, DevOps, and Configuration Management

## Core Principle: "Code Up, Content Down"

- **Code** (modules, themes, config YAML) flows **up** from dev → staging → production.
- **Database and files** (content, media) flow **down** from production → staging → dev.
- Production is the source of truth for content. Git is the source of truth for code and config.

## Which CLI: `drush` on Drupal 11, `dr` on Drupal 12

| Site | CLI | How commands are run |
|---|---|---|
| Drupal 11 with Drush 13 | `vendor/bin/drush` | `drush deploy`, `drush updatedb`, `drush cr` |
| Drupal 12 (or 11.5) with Drush 15 | `vendor/bin/dr` | `dr deploy && dr cache:rebuild`, `dr updatedb` |

Drush 15 is the only Drush that installs on Drupal 12. It is no longer a separate program: it adds its commands (`deploy`, `updatedb`, `config:*`, `sql:*`, `state:*`, `user:*`, `maint:*`, `cache:*`, `ex:install`) to core's `dr`, and its `drush` executable only prints "call dr" and exits with an error. The examples below are written with `drush`; on a Drush 15 site run the same command name through `dr`, and check `dr list` for what exists: `dr cr` works (it is core's alias for `cache:rebuild`), other Drush 13 aliases and options may not. Known differences in 15.0.0: `--yes`/`-y` is gone, use `--no-interaction` (`dr updatedb --no-interaction`, `dr sql:drop --no-interaction`); there is no `site:install`, and core's `dr install` has no `--existing-config` or `--db-url`, so CI that installed from config needs its own install script; and `dr deploy` does not fully rebuild caches (next section). Details and what Drush 15 dropped are under "Command-Line Tools" below.

## Standard Post-Deploy Steps

```bash
# Single command
drush deploy

# Which is equivalent to:
drush updb              # run database update hooks
drush config:import     # import config from code (sync directory)
drush cr                # clear all caches

# Full deploy script pattern (non-production)
git checkout main
git pull
composer install --no-dev
drush sql:sync @prod @self        # sync production DB down (NOT on production!) — Drush 13 only
drush rsync @prod:%files @self:%files  # sync production files down (NOT on production!) — Drush 13 only
drush deploy
```

### `dr deploy` Is Not `drush deploy`: Rebuild Caches Afterwards

On Drush 15 the deploy command runs `updatedb`, `config:import`, a cache flush, `deploy:hook` and `cache:warm`. The cache step is not the `cache:rebuild` command: Drush calls `drupal_flush_all_caches()` inside the running process, because core's `cache:rebuild` boots a second kernel and would strand the steps that follow. That flush is weaker than `cache:rebuild`, which boots a fresh kernel and runs the full `drupal_rebuild()`. Discovery caches can survive it, most visibly after `config:import` has uninstalled a module in the same run and when the cache backend persists outside the process (Redis or Memcache; with a data volume the entries also outlive a container restart, so a redeploy alone does not clear them). The symptom is 500s a few seconds *after* `[OK] Deployment complete.`, such as `PluginException: Plugin (...) instance class "Drupal\uninstalled_module\..." does not exist`, while `config:status` shows no differences. Do not treat a successful `dr deploy` as proof that caches are clear:

```bash
vendor/bin/dr deploy
vendor/bin/dr cache:rebuild    # separate process; always run it after deploy on Drush 15
```

**Never run `sql:sync` or `rsync` on production** — it would overwrite live data.

## Environment Workflow

```
local → feature branch → dev → staging → production
```

- **Local:** Full codebase, production DB synced down (sanitized), all dev modules enabled.
- **Dev:** Continuous deployment from main branch. Dev modules enabled. Verbose logging.
- **Staging:** Release candidate testing. Production DB synced. No dev modules.
- **Production:** Tagged releases only. Never direct commits. No dev modules.

## Configuration Split (Environment-Specific Config)

Use `drupal/config_split` to manage configuration that differs between environments.

### Setup Example

```yaml
# config/sync/config_split.config_split.production.yml
id: production
label: Production
status: true
folder: config/envs/production
module:
  views_ui: 0    # disable Views UI on production
  devel: 0       # disable Devel on production
  dblog: 0       # disable DB log on production
```

```bash
# On production:
drush config:import --source=config/sync --delta

# Or with the split-aware commands:
drush cim   # automatically applies active splits based on environment
```

### What to Put in Each Split

| Split | Modules to disable | Settings to override |
|---|---|---|
| Production | `views_ui`, `devel`, `dblog` | `system.logging` (errors off), CSS/JS aggregation on |
| Development | — | CSS/JS aggregation off, verbose logging, Twig debug |
| CI | `dblog` | Performance settings off |

## Disabling Development Modules on Production

Production environments must have these modules disabled:
- `views_ui` — Views editing UI
- `devel` / `kint` — Developer tools (security risk)
- `dblog` — Database logging (performance, storage)
- `field_ui` — Field UI editing

Enabling production instead:
- `syslog` — System logging to OS log (faster, enterprise log aggregation)

In `settings.php` for production:
```php
$config['system.logging']['error_level'] = 'hide';
$config['system.performance']['css']['preprocess'] = TRUE;
$config['system.performance']['js']['preprocess'] = TRUE;
```

## Composer Best Practices

```json
{
  "require": {
    "drupal/core-recommended": "^12",
    "drupal/core-composer-scaffold": "^12",
    "drupal/core-project-message": "^12",
    "drupal/pathauto": "^1.13",
    "drush/drush": "^15"
  },
  "require-dev": {
    "drupal/core-dev": "^12"
  },
  "config": {
    "platform": {
      "php": "8.5.0"
    },
    "allow-plugins": {
      "composer/installers": true,
      "cweagans/composer-patches": true,
      "drupal/core-composer-scaffold": true,
      "drupal/core-project-message": true,
      "php-http/discovery": true,
      "phpstan/extension-installer": true,
      "symfony/runtime": true,
      "tbachert/spi": true
    }
  },
  "extra": {
    "patches": {
      "drupal/some_module": {
        "Fix important bug #1234567": "patches/fix-bug.patch"
      }
    }
  }
}
```

**Rules:**
- Start from `drupal/recommended-project`; `drupal/legacy-project` is abandoned since 11.4.
- Commit `composer.lock` to Git — it guarantees identical builds across environments.
- Use `composer install --no-dev` in production (excludes dev tools from the deployment).
- Set `platform.php` to the production PHP version (8.5 for Drupal 12) — prevents a `composer update` from pulling packages incompatible with your PHP version.
- `symfony/runtime` is a Composer plugin since 11.4; it must be in `allow-plugins` or `composer install` fails.
- `drupal/core-recommended` allows minor updates of core's dependencies since 11.4 and no longer pins Guzzle, Twig or the polyfills; `composer update "drupal/core-*" --with-dependencies` is the normal update command.
- Never commit the `vendor/` directory.
- Never manually modify files in `vendor/` or `web/core` — use patches instead.
- Patching: use `cweagans/composer-patches` — patches are tracked in `composer.json`, applied automatically on `composer install`.

## Backup Before Production Deployment

```bash
# Create a database backup before any production deploy
drush @prod sql:dump > backup-$(date +%Y%m%d-%H%M%S).sql

# After a failed deployment, restore:
drush @prod sql:cli < backup-TIMESTAMP.sql
git checkout [previous-tag]
composer install --no-dev
drush deploy
```

Always verify a backup exists before any production change.

## Git Workflow

```bash
# Feature development
git checkout -b feature/my-feature
# ... make changes, export config ...
drush cex
git add config/sync/
git commit -m "Add new feature configuration"
git push origin feature/my-feature

# Create pull request → code review → merge to main
# Tag releases for production
git tag v1.2.0
git push origin v1.2.0
```

**Rules:**
- Never commit directly to the `main`/`master` branch.
- Use pull/merge requests for all changes — enables code review.
- Tag releases (`v1.1.0`, `v1.2.0`) for staging and production deployments.
- Run automated tests in CI on every pull request before merging.

## Drush Site Aliases (Drush 13, Drupal 11 Only)

Drush 15.0.0 has no site aliases, `sql:sync` or `rsync`. On a Drupal 12 site do the same work with SSH and plain tools: `ssh prod 'cd /var/www/html && vendor/bin/dr sql:dump --gzip' > prod.sql.gz`, then `gunzip -c prod.sql.gz | vendor/bin/dr sql:cli`, and `rsync` for files.

```php
// drush/sites/prod.site.yml
prod:
  host: prod.example.com
  user: deploy
  root: /var/www/html
  uri: https://www.example.com

staging:
  host: staging.example.com
  user: deploy
  root: /var/www/html
  uri: https://staging.example.com
```

```bash
# Run a command on production
drush @prod status
drush @prod sql:dump > backup.sql

# Sync production DB to local
drush sql:sync @prod @self
```

## Stage File Proxy (Development)

Install `drupal/stage_file_proxy` on non-production environments to serve files from production without syncing gigabytes of assets:

```php
// settings.local.php
$config['stage_file_proxy.settings']['origin'] = 'https://www.example.com';
$config['stage_file_proxy.settings']['hotlink'] = FALSE;
```

Files are fetched from production on first request and cached locally.

## Database Sanitization

When syncing the production database to a development environment, sanitize PII:

```bash
drush sql:sync @prod @self
drush sql:sanitize   # replaces emails and passwords with safe values
```

Or use a custom sanitize script to handle project-specific sensitive fields.

## Content Moderation and Deployment

When deploying with Content Moderation enabled:
1. Export and import config includes workflow definitions
2. Content in any workflow state persists across deployments
3. Test workflow transitions on staging before production

## Local Development Setup

1. Install DDEV (community-standard containerized environment)
2. Run `ddev start` to bring up the environment
3. Pull production data: `ddev drush sql:sync @prod @self` on Drush 13; on Drush 15 import a dump (`ddev import-db --file=prod.sql.gz`)
4. Pull files: `ddev drush rsync @prod:%files @self:%files` on Drush 13, plain `rsync` otherwise (or use Stage File Proxy)
5. `ddev drush deploy` (Drush 15: `ddev exec dr deploy`, then `ddev exec dr cache:rebuild`) to apply any pending updates
6. `ddev exec dr user:login` (or `ddev drush user:login` on Drush 13) to get a one-time admin login link

Local `settings.local.php` should include:
```php
// Disable production caches
$settings['cache']['bins']['render']        = 'cache.backend.null';
$settings['cache']['bins']['page']           = 'cache.backend.null';
$settings['cache']['bins']['dynamic_page_cache'] = 'cache.backend.null';

// Stage File Proxy
$config['stage_file_proxy.settings']['origin'] = 'https://www.example.com';

// Verbose error reporting
$config['system.logging']['error_level'] = 'verbose';
```

## Command-Line Tools: `dr`, Drush 15 and Drush 13

| | Core `dr` (11.4+) | Drush 15 | Drush 13 |
|---|---|---|---|
| Runs on | Drupal 11.4+ and 12 | Drupal 11.5+ and 12, PHP 8.3+ | Drupal 11 only (conflicts with core 12) |
| Install | ships with core, `vendor/bin/dr` | `composer require drush/drush:^15` | `composer require drush/drush:^13` |
| Executable | `dr` | `dr` (the `drush` script exits with an error) | `drush` |
| Commands | `cache:rebuild`, `system:cron`, `system:status`, `user:login`, `install`, `ex:install`, `quick-start`, `server`, `generate-theme`, `recipe:apply`, `recipe:info`, `content:export` | adds `deploy`, `updatedb`, `config:*`, `sql:dump/cli/query/drop/sanitize`, `state:*`, `user:*`, `role:*`, `queue:*`, `maint:*`, `watchdog:*`, `php:eval` and more to `dr` | hundreds, plus site aliases, `sql:sync`, `rsync`, generators |
| Module commands | `src/Command/` `#[AsCommand]` classes | the same `src/Command/` classes | `src/Drush/Commands/` classes extending `DrushCommands` |

What changes for scripts that move from Drush 13 to Drush 15 (checked against 15.0.0; the current release is 15.0.1):

| Drush 13 habit | On Drush 15 |
|---|---|
| `drush <command>` | `vendor/bin/dr <command>`; the `drush` script prints a pointer and exits 1 |
| `--yes` / `-y` on any command | `--no-interaction`. `-y` exists only on `config:import`, `config:export`, `ex:install` and `ex:uninstall`; `dr updatedb -y` is an error |
| `--uri` / `-l`, `DRUSH_OPTIONS_URI` | `--url`, or the `DRUPAL_URI` environment variable. Without either, links from `dr user:login` point at `http://localhost` |
| `cex`, `st` | No such aliases: `config:export`, `system:status` (or `status`). `cr`, `uli`, `en`, `pmu`, `updb`, `cim`, `sqlq` and `ev` still work |
| `drush site:install` | Not in Drush 15. Core's `dr install` installs into SQLite only and reports "already installed" when `settings.php` defines a database (core issue 3594320); use the web installer or import a database |
| Site aliases, `sql:sync`, `core:rsync`, `drush.yml` | Gone. Use the host's CLI or SSH, and Composer scripts or a task runner for shared options |
| `migrate:*`, `locale:*`, `language:*`, `field:*`, `views:*`, `twig:*`, `pm:list`, `generate`, `archive:*` | Gone, with no replacement named. A contrib module may provide its own once it ports its commands |
| Commands that contrib or custom modules add | Only those ported to `src/Command/`. A module can be Drupal 12-ready and still have no working commands |
| Update functions sharing statics or globals in one run | Each runs in a separate worker process |

On Drupal 12, Composer may refuse `drush/drush:^15` until `chi-teck/drupal-code-generator:4.x-dev` is allowed, because the stable 4.2 requires Symfony Console 7.

Drush 14 was never released. `core/scripts/drupal` is deprecated and removed in 13; use `vendor/bin/dr` for `generate-theme`, `recipe:apply` and friends. Core marks the `dr` command API `@internal` and experimental, so keep commands thin.

**For a module that targets `^11.5 || ^12`, write one `src/Command/` class per command.** It runs under core's `dr` on both versions, and that is all Drush 15 reads. Put the business logic in a service and keep the command a thin wrapper. Add a `src/Drush/Commands/` class only when a Drupal 11 site on Drush 13 needs the command under `drush`, and delete it when the site moves to 12.

### Service Holding the Logic

```php
// src/Sync/ProductSync.php — plain service registered in my_module.services.yml
final class ProductSync {
  public function run(string $id, bool $dryRun = FALSE): int { /* ... */ }
}
```

### Core `dr` Command (11.4+)

Invokable class in `src/Command/`, discovered by the `#[AsCommand]` attribute, autowired, no `services.yml` entry. Command namespace is the module name with hyphens; never use the bare `core` namespace.

```php
namespace Drupal\my_module\Command;

use Drupal\my_module\Sync\ProductSync;
use Symfony\Component\Console\Attribute\Argument;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Attribute\Option;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Output\OutputInterface;

#[AsCommand(
  name: 'my-module:sync',
  description: 'Sync products from the remote API.',
  aliases: ['mms'],
)]
final class SyncCommand {

  public function __construct(
    private readonly ProductSync $sync,
  ) {}

  public function __invoke(
    OutputInterface $output,
    #[Argument('The product ID to sync.')]
    string $id,
    #[Option('Simulate without saving.')]
    bool $dryRun = FALSE,
  ): int {
    $count = $this->sync->run($id, $dryRun);
    $output->writeln("Synced $count products.");
    return Command::SUCCESS;
  }

}
```

Run with `vendor/bin/dr my-module:sync 42 --dry-run` (or `ddev exec dr ...`). Return `Command::SUCCESS` / `Command::FAILURE`; write with `OutputInterface`, log through the injected logger. The `#[Ask]` attribute prompts interactively for a missing argument.

### Drush 13 Command (Drupal 11 Sites Only)

Drush 13 discovers commands in `src/Drush/Commands/` through attributes, autowired with `AutowireTrait`. Drush 15 has no `DrushCommands` base class, no `AutowireTrait` and no `drush.services.yml`; none of this carries over to Drupal 12.

```php
namespace Drupal\my_module\Drush\Commands;

use Drupal\my_module\Sync\ProductSync;
use Drush\Attributes as CLI;
use Drush\Commands\AutowireTrait;
use Drush\Commands\DrushCommands;

final class MyModuleCommands extends DrushCommands {

  use AutowireTrait;

  public function __construct(
    private readonly ProductSync $sync,
  ) {
    parent::__construct();
  }

  #[CLI\Command(name: 'my-module:sync', aliases: ['mms'])]
  #[CLI\Argument(name: 'id', description: 'The product ID to sync.')]
  #[CLI\Option(name: 'dry-run', description: 'Simulate without saving.')]
  public function sync(string $id, array $options = ['dry-run' => FALSE]): void {
    $count = $this->sync->run($id, (bool) $options['dry-run']);
    $this->logger()->success(dt('Synced @count products.', ['@count' => $count]));
  }

}
```

Keep the same command name in both so documentation and CI scripts only change the executable. When porting an existing Drush 13 command to `src/Command/`: one class per command instead of one method, `#[AsCommand]` for `#[CLI\Command]`, `#[Argument]`/`#[Option]` on `__invoke()` parameters, `$this->t()` for `dt()`, an injected logger and `SymfonyStyle` for `$this->logger()`/`$this->io()`, and validation inside `__invoke()`.

### Old Drush Style — Do Not Use

```php
// Drush 9–12 style — drush.services.yml-registered class with @command annotations
class OldStyleCommands extends DrushCommands {
  /**
   * @command my_module:process
   * @argument id The entity ID
   */
  public function process(string $id): void { ... }
}
```

---

## Recipes — Configuration Packages

**Recipes** replace Distributions as the recommended way to apply reusable configuration. Unlike modules, recipes are applied once and leave no ongoing maintenance coupling.

### Recipe Structure

```
recipes/my-recipe/
├── recipe.yml        # metadata + instructions
└── config/           # optional: config YAML to install
```

```yaml
# recipe.yml
name: 'My Recipe'
description: 'Configures the site for a specific use case'
type: 'Site'

recipes:
  - core/recipes/content_editor_role

install:
  - my_module
  - pathauto
  - metatag

config:
  actions:
    my_module.settings:
      setMultiple:
        enabled: true
        max_items: 20
    core.extension:
      installModule:
        - views_ui   # only on dev environments — exclude from production recipe
```

### Applying a Recipe

```bash
# Via the core CLI (11.4+)
vendor/bin/dr recipe:apply path/to/recipes/my-recipe
vendor/bin/dr recipe:info path/to/recipes/my-recipe

# Via Drush 13 (Drupal 11)
drush recipe path/to/recipes/my-recipe
```

Since 11.4 recipes install extensions in batches; code that drove recipes programmatically should call `RecipeRunner::installModules()`. Install profiles can list recipes to apply automatically (11.5), which is the preferred way to build a reusable "site template" instead of a distribution.

### Recipe vs Module vs Distribution

| | Recipe | Module | Distribution |
|---|---|---|---|
| Applied once | Yes | No (installed/uninstalled) | At install only |
| Ongoing maintenance | None | Yes | Yes (coupled to distro) |
| Reversible | No | Yes | No |
| Config changes after apply | Site owns it | Module owns it | Distro owns it |
| Composer distribution | Yes (`composer/installers`) | Yes | Yes |

**Use Recipes** for: initial site configuration, enabling a set of features, applying a content model without ongoing module coupling.

---

## Key Admin Paths Reference

| Path | Purpose |
|---|---|
| `/admin/reports/status` | Site status, warnings, errors, platform requirements |
| `/admin/config/development/configuration` | Config sync: compare filesystem vs database |
| `/admin/config/development/performance` | Cache settings, CSS/JS aggregation |
| `/admin/config/development/logging` | Error reporting verbosity |
| `/admin/config/development/settings` | Twig debug, render cache disable |
| `/admin/modules` | Enable/disable modules |
| `/admin/reports/updates` | Available security and module updates |
| `/admin/people/permissions` | Permission management |
| `/admin/structure/views` | Views management |
| `/admin/structure/types` | Content type management |
| `/admin/structure/taxonomy` | Taxonomy management |

## Update Functions and Deploy Order

- **Update functions run before configuration is imported.** `updatedb` comes first in both `drush deploy` and `dr deploy`. An update or post-update function cannot use config, fields or modules that arrive in the same release's config; put that work in a deploy hook (`hook_deploy_NAME()` in `MODULE.deploy.php`), which runs after the import.
- **An update that writes to an external system runs on every database it meets**: each developer copy, each preview environment, production. Guard it by environment, or keep external writes out of update functions.
- **Never edit or renumber an update function that has shipped.** To cancel one, replace its body with a no-op at the same number, so sites that already ran it and sites that have not end in the same state.
- **Check maintenance mode after a failed or killed update run.** It can be left on, and running the updates again does not turn it off (`dr maint:status`, `dr maint:disable`; observed on Drush 13, where the commands are `drush maint:*`).
- **Supporting `dr` and Drush 13 from one module:** put the whole command in `src/Command/` as an `#[AsCommand]` class and add a thin subclass in `src/Drush/Commands/` that repeats the attribute. Devel does this.
