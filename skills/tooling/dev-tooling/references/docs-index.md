# Documentation index

How to fill a Grounded Docs server with the documentation a project's stack needs, at the versions the project uses. Load this file when a detected framework has a recipe below, or a server is registered.

The server does the crawling, conversion and search. It does not know where a library's documentation lives, and a crawl with the wrong start URL or scope reports `completed` after indexing one page. The recipes below are the settings that are known to work; do not improvise a crawl for a framework that has one.

## Status rows

Add one row to the status table for each detected framework that has a recipe, with "Where" set to `agent`:

| Tool | Where | Tier | Scope | Status | Action |
|---|---|---|---|---|---|
| Laravel 12 docs | agent | ask | agent | missing | ask: index with the Laravel recipe |

- **No server registered:** do not add these rows. The server entry in `agent.md` is the ask, and its reason names these frameworks.
- **present:** the server has the framework at the project's major, as `find_version` reports.
- **outdated:** only an older major is indexed. Searches would fall back to it silently.
- **missing:** not indexed at all.
- **unsettled:** the recipe has no tested crawl yet, as with Drupal. Report it with the reason in one line; there is nothing to offer.

In check mode, these rows come from `list_libraries` and `find_version`, which only read the index. In init mode, each missing or outdated row is an ask, run through the loop below.

## The loop

1. **Versions.** Read each framework's version from the detect script: `drupal.core`, `laravel.framework`, `rust[<dir>].frameworks`, which prints the locked version, and `js[<dir>].frameworks`, which prints the declared range and the installed version. Prefer the installed or locked version over the range.
2. **What is indexed.** Call `list_libraries`, then `find_version` with `targetVersion` set to `<major>.x` for each framework. A version counts as indexed only when the major matches; `find_version` and `search_docs` fall back to the closest older version, so a project on Laravel 13 is served Laravel 12 without a warning.
3. **Offer the missing ones.** List each missing framework and version with its recipe in one line, and scrape only the ones the user agrees to. The index is shared by everyone who uses the server, so a scrape is not a private change.
4. **Scrape** with `scrape_docs`, using the recipe's arguments. It returns a job ID; poll `get_job_info` until the status is `completed` or `failed`. A large site takes several minutes.
5. **Verify.** `completed` does not mean it worked. Run each of the recipe's check queries with `search_docs` and confirm the results come from the expected paths. When the server has `list_pages`, also check the page count is in the recipe's range. A failed check means the crawl went wrong: remove the version with `remove_docs` and report it rather than leaving a broken index.

## Naming

- **Library:** the recipe's name, lower case, with no version in it. `laravel@12` is a library called `laravel@12`, not version 12 of `laravel`.
- **Version label:** `<major>.0.0` for documentation published once per major, such as Laravel's. `scrape_docs` takes the label literally, while `search_docs` treats it as semver, so the label must parse as one.
- **Searching:** pass `version: "<major>.x"`. Never omit the version, which means the newest indexed one.

Write these two rules into the project's `AGENTS.md` as one line when the user agrees, so later sessions search with the right version without loading this file.

## Recipes

Each recipe states the arguments for `scrape_docs`, the check queries, and the date it was last tested.

### Laravel

- **Skip when** Laravel Boost is present: its documentation tool already searches the framework's docs by version. Offer the recipe only without Boost, or when the user asks.
- **Library:** `laravel`, version `<major>.0.0`.
- **Arguments:**

```json
{
  "url": "https://laravel.com/framework/docs/<major>.x",
  "library": "laravel",
  "version": "<major>.0.0",
  "maxDepth": 2,
  "scope": "hostname",
  "includePatterns": "/^https:\\/\\/laravel\\.com\\/framework\\/docs\\/<major>\\.x/"
}
```

- **Why these settings:** `laravel.com/docs/<major>.x` redirects to `/framework/docs/<major>.x`, and with the default `subpages` scope the crawl stays under the old path and indexes one page. `hostname` scope with the include pattern follows the redirect and keeps the crawl to one major.
- **Check queries:** "route parameter regular expression constraint" from `/routing`, "eloquent eager loading relationships" from `/eloquent-relationships`, "queue job retry backoff" from `/queues`.
- **Known noise:** code blocks arrive twice, once with line numbers run into the code. Search still works; results cost more tokens.
- **Tested:** 2026-10-19, Laravel 12.

### Next.js

- **Library:** `nextjs`, version `<major>.0.0`.
- **Router:** index `/docs/app` for the App Router and `/docs/pages` for the Pages Router, the one the project uses. An `app/` or `src/app/` directory means the App Router.
- **Arguments:**

```json
{
  "url": "https://nextjs.org/docs/app",
  "library": "nextjs",
  "version": "<major>.0.0",
  "maxDepth": 3
}
```

  Keep the default `maxPages` of 1000. A 60-page crawl indexed the guides but stopped before the API reference.
- **Older majors:** the site says older versions are published at `/docs/<major>/...`. Untested; use that start URL for a project behind the current major, and check the results' URLs carry the version.
- **Check queries:** "server actions revalidate cache" from `/getting-started/revalidating`, "generateStaticParams" with a result from `/api-reference/`.
- **Tested:** 2026-10-19, the current docs (Next.js 16). The site serves Markdown and an `llms.txt`, so pages arrive clean.

### Laravel Rust

- **Skip when** the application has the framework's own guidance, which a new one does: `AGENTS.md`, skills under `.agents/skills/`, and the complete guides bundled inside the `laravel-rust` crate at the exact version in `Cargo.lock`. The `writing-laravel-rust-apps` skill has a script that prints the path to them. That is closer to the project's version than any index, in the way Laravel Boost is for Laravel. Add no row; say in one line that the bundled guides cover it.
- **Status: unsettled**, for an application without that guidance (an older one, or one where it was removed) or when the user asks for the index anyway. No crawl has been tested. Report it with the reason rather than attempting one.
- **What is known** (read 2026-12-31 and 2027-01-01, not crawled):
  - The documentation is at `https://laravel.com/rust/docs`, published as version `0.x`, with pages under `/rust/docs/0.x/<page>`. `https://laravel.com/docs/rust` returns 404.
  - Every page has a Markdown variant at the same URL with `.md` added, and `https://laravel.com/rust/docs.md` is a Markdown index of them, so pages should arrive clean.
  - The framework is in beta, and `0.x` is one label for every release before 1.0. An index labelled `0.0.0` would not say which `0.x` release it was crawled at, so record the crawl date and re-crawl after a framework upgrade.
- **Likely route:** start at `https://laravel.com/rust/docs/0.x` with `hostname` scope and an include pattern for `/rust/docs/0.x`, as the Laravel recipe does, library `laravel-rust`. Test it under a throwaway library name first, per "Adding a recipe", with check queries from `/routing`, `/migrations` and `/queues`.

### Drupal

- **Status: unsettled.** No tested recipe yet. Say so in the report rather than attempting a crawl.
- **What fails** (tested 2026-10-19):
  - `www.drupal.org` and `api.drupal.org` answer the scraper with a Fastly bot-challenge page. A crawl would index the challenge page and report `completed`. Do not try to get past the challenge.
  - Scraping `github.com/drupal/core/tree/<branch>` indexed no documents, with or without include patterns, on a server older than v3.3.0. Retest on a current server before concluding the GitHub route is closed.
  - A zip archive URL fails with `no pipeline can read it`; archives are read only from local paths.
- **Likely route:** a checkout of `drupal/core` at the project's branch (such as `12.0.x`) on the server's host, indexed through a `file://` URL. The folder must be in the server's allowed roots (`DOCS_MCP_SCRAPER_SECURITY_FILE_ACCESS_ALLOWED_ROOTS`), which is server-side setup only the user can do. The hook documentation lives in `*.api.php` files. Change records stay unreachable on any route, because they live only on drupal.org.

## Adding a recipe

Test it on the server before writing it down: scrape under a throwaway library name, run the check queries, then remove it. Record the arguments, why any non-default setting is there, two or three check queries with their expected paths, and the date and version tested.
