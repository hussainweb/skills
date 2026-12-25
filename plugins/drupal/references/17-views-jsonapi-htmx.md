# Views, JSON:API and HTMX

Three areas where code that looks right behaves differently from what its author expects. Each rule here was checked against the Drupal 12.0.1 source; where the Drupal 11.5 behaviour differs, the text says so.

## Views

### Relationships load entities whether or not a field uses them

For every relationship on a display whose base is an entity table, the SQL query plugin loads the related entities for all result rows (`Sql::loadEntities()` calls `loadMultiple()` once per relationship). This happens for any relationship that is present, used by a field or not.

- `required: true` on a relationship only chooses an INNER JOIN over a LEFT JOIN. It has no effect on the entity loading.
- A relationship kept "in case we need it" costs an entity load per row on every uncached render. Remove relationships no field, filter, sort or argument uses.
- **An empty list on a display does not override the default display.** A display that sets `relationships: {}` still inherits the master display's relationships unless the section is marked as overridden: `display_options.defaults.relationships: false`. The same holds for `fields`, `filters`, `sorts` and `arguments`. When a per-display change "does nothing", check `defaults` first.

### Caching

- **A view's cache metadata is fixed when the view is saved** and is not recalculated on config import; see `09-caching.md`.
- **The Time-based cache plugin still uses cache tags.** Results are also invalidated by the view's tags (the entity type's list tag among them), so a long time setting does not protect a view on a busy entity type from being rebuilt. Tag-based caching is the default and usually the right choice; reach for Time-based only with a reason.
- **Any SQL pager adds the `url.query_args` context**, as do table click-sorting and exposed sorts, so each distinct query string is a separate cache entry. A paged view on a public page multiplies cache entries by the query strings visitors and crawlers request, including junk parameters.
- **The full pager runs a COUNT query** over the whole result set on every uncached render. Where the total is not shown, use the mini pager, which does not.

### Review checks for a view

- No relationship without a consumer.
- Rendering entities (`row: entity:node` with a view mode) rather than many fields, where the view mode is already render-cached.
- Access set on the display (permission or role), not left at "unrestricted" for anything but public content.
- For a view that lists unpublished or access-controlled content: "Disable SQL rewriting" is off, so node grants and entity query access apply.

## JSON:API

### Filter access hooks return an array, not one access result

`hook_jsonapi_ENTITY_TYPE_filter_access()` and `hook_jsonapi_entity_filter_access()` say which subsets of an entity type a user may filter across. They must return an array of access results keyed by subset:

```php
namespace Drupal\my_module\Hook;

use Drupal\Core\Access\AccessResult;
use Drupal\Core\Entity\EntityTypeInterface;
use Drupal\Core\Hook\Attribute\Hook;
use Drupal\Core\Session\AccountInterface;
use Drupal\jsonapi\JsonApiFilter;

final class JsonApiHooks {

  #[Hook('jsonapi_llama_filter_access')]
  public function llamaFilterAccess(EntityTypeInterface $entity_type, AccountInterface $account): array {
    return [
      JsonApiFilter::AMONG_ALL => AccessResult::allowedIfHasPermission($account, 'administer llamas'),
      JsonApiFilter::AMONG_PUBLISHED => AccessResult::allowedIfHasPermission($account, 'view published llamas'),
      JsonApiFilter::AMONG_OWN => AccessResult::allowedIfHasPermission($account, 'view own llamas'),
    ];
  }

}
```

- Returning a bare `AccessResult` is not an error. No subset is allowed, the query gets a condition that can never match, and the collection comes back empty. The empty response is then cached.
- The subsets are `AMONG_ALL`, `AMONG_PUBLISHED`, `AMONG_ENABLED` and `AMONG_OWN`. The global constants `JSONAPI_FILTER_AMONG_*` are deprecated since 11.3 and removed in 13; use the `JsonApiFilter` class constants.
- A custom entity type exposed through JSON:API with no implementation of this hook cannot be filtered by anyone without its admin permission. An empty filtered collection for a non-admin is the usual symptom.

### Other JSON:API facts that matter in a review

- JSON:API exposes every entity type and bundle the user has access to. It adds no access control of its own, so entity access and field access (`hook_entity_field_access()`) are the security boundary. Review those, not the API.
- Leave it read-only (`jsonapi.settings:read_only`) unless the site needs writes.
- Since 12.0.1 and 11.5.1, the `meta.omitted` section that names resources left out for access reasons appears only when `jsonapi.debug` is `true` in the services file. Do not build client behaviour on it.
- For a custom endpoint that returns JSON, return a `CacheableJsonResponse` with cache metadata; see `09-caching.md`.

## HTMX

Core has shipped htmx and a PHP API for it since 11.3. Prefer it to the older `#ajax` system for new dynamic behaviour: it needs no custom JavaScript for most cases and the responses are ordinary render arrays. `#ajax` still works and existing forms need not be converted.

### The builder

`Drupal\Core\Htmx\Htmx` collects htmx attributes and response headers and applies them to a render element:

```php
use Drupal\Core\Htmx\Htmx;
use Drupal\Core\Url;

(new Htmx())
  ->post(Url::fromRoute('my_module.options', ['type' => $type]))
  ->onlyMainContent()
  ->select('[data-drupal-selector="edit-options-wrapper"]')
  ->target('[data-drupal-selector="edit-options-wrapper"]')
  ->swap('outerHTML')
  ->applyTo($form['type']);
```

- `get()`, `post()`, `put()`, `patch()` and `delete()` take a `Url` and set the request.
- `onlyMainContent()` asks for the main content alone, without the page chrome, by adding the `drupal_htmx` wrapper format. The response still carries the libraries the content needs.
- `select()` picks the part of the response to use, `target()` the element to replace, `swap()` the strategy. `swapOob()` updates a second element from the same response.
- `applyTo($element)` writes the attributes and attaches the htmx library. Call it last. Core's `ConfigSingleExportForm` is a complete worked example of dependent form elements.

### Routes and requests

- A route that only ever serves htmx fragments sets the option `_htmx_route: TRUE`; it then always renders main content only.
- In a controller or form, `use HtmxRequestInfoTrait` to ask about the request: `isHtmxRequest()`, `getHtmxTarget()`, `getHtmxTriggerName()`, `getHtmxCurrentUrl()`. The trait needs a `getRequest()` method: `FormBase` already has one, and a controller adds one that returns the current request from the injected request stack.
- An htmx response is a normal render array, so access checks, cache metadata and attached libraries work as for any page. Give the fragment route the same access requirement as the page it belongs to; a fragment route is reachable directly.
- JavaScript behaviours attach to swapped-in content automatically; write behaviours with `once()` as usual.

### The class changed between 11.5 and 12

Drupal 12 ships htmx 4 and the builder follows it. Code that must run on both `^11.5` and `^12` has to stay on the methods both versions have.

| | Methods |
|---|---|
| Only in 11.5 (removed in 12) | `disabledElt()`, `disinherit()`, `ext()`, `history()`, `inherit()`, `params()`, `prompt()`, `request()`, `triggerAfterSwapHeader()`, `triggerAfterSettleHeader()` |
| Only in 12 | `action()`, `config()`, `ignore()`, `method()`, `morphSkip()`, `morphSkipChildren()`, `query()`, `status()` |
| In both | `get()`, `post()`, `put()`, `patch()`, `delete()`, `onlyMainContent()`, `select()`, `selectOob()`, `target()`, `swap()`, `swapOob()`, `trigger()`, `vals()`, `include()`, `indicator()`, `confirm()`, `boost()`, `pushUrl()`, `replaceUrl()`, `sync()`, `validate()`, `preserve()`, `encoding()`, `disable()`, `on()`, `historyElt()`, the `*Header()` methods other than the two above, and `applyTo()` |

Guides written for 11.3 often use the two `triggerAfter*Header()` methods; on 12 use `triggerHeader()`.
