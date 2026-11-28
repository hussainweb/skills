# Tracking Coolify Releases

Coolify ships fast and its release notes are a summary, not a specification. This file is the memory of what past analyses found, and the method that produced it, so that checking a new release does not mean re-deriving every earlier version.

Use it when asked what changed in Coolify, whether it is safe to upgrade, or whether a new release affects an existing setup.

## 1. Where to resume from

The **version anchor** in `SKILL.md` — the "Stable line at time of writing" row — records the last version analysed. Everything past it is unexamined.

```sh
gh release list --repo coollabsio/coolify --limit 20
```

Diff the gap. Update the anchor when the analysis is done, or the next session cannot tell what was covered.

The open questions in `08-troubleshooting.md` §4 are the other half of the state: what was looked at and deliberately *not* resolved.

## 2. The clone

A blobless clone makes every check that follows cheap, and lets you read any tag without a full history:

```sh
git clone --filter=blob:none --no-checkout \
  https://github.com/coollabsio/coolify.git coolify
```

Put it in a scratch directory, never in a tracked repo. `git show <tag>:<path>` and `git diff <tagA>..<tagB> -- <paths>` are the two commands that do the work.

Note that `git log -S` over a blobless clone fetches blobs on demand and can be very slow. Prefer diffing two tags directly.

## 3. What to diff

Whole-release diffs are too large to read. These paths carry almost everything that changes behaviour:

| Concern | Paths |
| --- | --- |
| Compose parsing and labels | `bootstrap/helpers/{parsers,docker,domains,shared}.php` |
| Deployment behaviour | `app/Jobs/ApplicationDeploymentJob.php`, `app/Traits/ExecuteRemoteCommand.php` |
| Git sources | `app/Livewire/Source/`, `bootstrap/helpers/github.php`, `app/Models/GithubApp.php` |
| Schema and defaults | `database/migrations` — read the added files, the defaults decide the upgrade impact |
| Remote execution | `bootstrap/helpers/remoteProcess.php` — sudo wrapping, credential context |
| Pinned component versions | `upstream.json` (helper, Sentinel, Traefik) since 4.6.0; `versions.json` before. The helper image itself is built in [coollabsio/coolify-helper](https://github.com/coollabsio/coolify-helper) |

A new migration's `->default(...)` is usually the fastest way to tell whether a change alters existing resources or only new ones.

## 4. The verification rule

**Check the tag, not the notes.** Release notes omit scope and occasionally describe the wrong cause. Two documented cases from past analyses:

- 4.3.22's host-path removal did not say that existing bind mounts keep deploying — only the diff showed the column and its deploy-time use were untouched.
- The 4.3.19 registry-credentials entry in `01-architecture-and-versions.md` §3 was originally written from symptoms during an outage and attributed the failure to a change in how the helper resolves the docker config. That code is identical from 4.1.2 to 4.3.23. The real change was the pull moving ahead of the container stop. Reading the tags caught it; reading the notes would not have.

Corollary, and the reason Rule 0 exists: a change that shipped alongside a recovery is not thereby its cause.

## 5. Standing threads

One long-running question gets re-checked every release. Two others closed: legacy escaping on Compose resources at 4.6.0, GitHub multi-org at 4.7.7 (below).

### ~~GitHub App across multiple organizations~~ — closed at 4.7.7

**4.7.7 supports it upstream** ([#5364](https://github.com/coollabsio/coolify/issues/5364), closed 15 Nov 2026). Installing the App on another account from Coolify adds a new source for that installation — a copy of the App's settings with its own `installation_id` and a new `installation_account` column — unless the source has no installation yet, or its current installation was removed or belongs to the same account. The repository picker shows each source's account. Read in the tag (`sourceForGithubInstallation()` in `app/Http/Controllers/Webhook/Github.php`), not yet exercised on a live instance.

Hand-assembled sources from the workaround below keep working. The Refetch rename no longer makes them indistinguishable, since the picker shows the account; "Update on GitHub" still builds its link from `organization`, so it still 404s on a hand-assembled source whose `organization` is the installation target. Sources Coolify creates copy `organization` from the original, so their link is right. What follows is the history.

A single GitHub App installed into several organizations is only partially supported: one Coolify source carries one `installation_id`, so each organization needs its own source, hand-assembled by reusing the same App ID, client ID, secrets and private key. Up to 4.4.x, push webhooks only reached applications under one of those sources, so automatic deploys did not work for the others; 4.5.0 fixes that (below).

Check, in order — any one of these changing is the news:

```sh
git grep -n "installation_id" <tag> -- database/migrations       # still a single column?
git show <tag>:resources/views/livewire/project/new/github-private-repository.blade.php \
  | grep -ci organization                                        # does the picker show the org yet?
gh issue view 5364 --repo coollabsio/coolify --json state,updatedAt
```

The single `installation_id` column, the missing organization field in the picker, and open issue 5364 are unchanged from 4.1.2 through 4.7.5. **What changed at 4.5.0 is webhook routing:** a GitHub App webhook is now matched to the source whose `installation_id` it carries, where before it went to the first source with that App ID — so pushes to repositories under every source but the first never found their applications. Automatic deploys on push should therefore now work for each per-organization source. This is the fix for [#11271](https://github.com/coollabsio/coolify/issues/11271), commit `492b17476`, with an upstream test; it is upstream's own version of [#11272](https://github.com/coollabsio/coolify/pull/11272), which proposed the same lookup — `installation.id` first, `app_id` as fallback — and was closed unmerged in its favour. #11272 was verified on a live instance; the 4.5.0 commit is not yet tested end to end here. Thread closed for webhooks; still open for the picker and the hazards below. Two hazards persist for anyone using the workaround (both re-checked at 4.5.0):

- **Do not press "Refetch" on the Permissions tab.** It overwrites the source's Coolify name with the real app slug — collapsing the distinct names that tell the organizations apart, since the resource picker shows only name and `html_url`.
- **"Update on GitHub" 404s.** The link is built as `/organizations/{org}/settings/apps/...` when `organization` is set, but in this setup that field is the installation *target*, not the app *owner*.

### ~~Legacy escaping on Compose resources (#12408)~~ — closed at 4.6.0

Pre-4.5.0 variables reached Compose containers backslash-escaped on 4.5.0–4.5.3. [#12408](https://github.com/coollabsio/coolify/issues/12408) closed on 2 Nov 2026 with commit `5cf1abc0f`, shipped in 4.6.0 the same day. Variables are **not** converted: `HasSecretManager::useExactEscaping()` returns exact escaping for a legacy variable that the pre-4.5 parser inlined, as listed by `dockerComposeVariablesWithStoredValueBeforeExactEscaping()` in `bootstrap/helpers/shared.php`. The fix was checked against the 4.4.7 parser, which did leave a plain `FOO=${FOO}` as a reference, so the upstream rule matches what 4.4.7 did. Detail in `01-architecture-and-versions.md` §3. If a regression is suspected later, diff those two functions.

### Compose routing and domains

The area that has changed most. Re-check whenever `parsers.php` or `docker.php` move: router and service label names, where domains are stored, how the backend port is resolved, and which credential context a pull runs in.

## 6. What has been found so far

Each row is a change that altered behaviour for an existing setup. Detail lives in `01-architecture-and-versions.md` §3.

| Version | Finding |
| --- | --- |
| 4.2.0 | State-changing API endpoints POST-only; Member role read-only |
| 4.3.0 | Traefik router names gain a hash suffix — the one change most likely to break custom proxy config; `docker_compose_domains` re-keyed to original service names; deploy confirmations removed |
| 4.3.3 | `traefik.docker.network` label added to every compose service |
| 4.3.8–4.3.9 | **Broken for Caddy** — `fqdnLabelsForCaddy()` called with an unknown named argument, 500 on any label generation. Fixed in 4.3.10 |
| 4.3.15 | Domain ports moved out of `fqdn` into `domain_port_overrides`, converted lazily on save; restart limits introduced with a default of 10; `COOLIFY_FQDN`/`COOLIFY_URL` stopped dropping every domain after the first |
| 4.3.16, 4.3.18 | Compose labels use each service's own ports; multi-service domains no longer inherit the application port |
| 4.3.17 | A removed compose service domain is no longer regenerated by a magic `SERVICE_URL_*` variable |
| 4.3.19 | Sentinel mandatory on regular servers, toggle read-only; compose images pulled before the old containers stop — which **inverted the `pull_policy: always` rule** |
| 4.3.21 | Restart limits made opt-in and existing tens reset to unlimited |
| 4.3.22 | Host-path volumes removed from UI and API. **Do not run this version** — untrimmed saved output makes a healthy container fail its own deployment |
| 4.3.23 | The 4.3.22 regression fixed, 96 minutes later |
| 4.4.0 | Registry logins in the UI and API, writing the SSH user's docker config; generated container names gain an ISO timestamp and an optional prefix, and applications with a stored custom name were migrated to consistent naming (no rolling update); `coolify.*` container labels keyed by UUID; variable names validated; proxy no longer re-attached to networks hourly; `coolify-realtime` container removed; logs need `read:sensitive` in the API; server roles; multi-server rules tightened; traffic analytics (enabling restarts the proxy); several non-root-server fixes |
| 4.4.1 | Sentinel 1.0.2, host image pinned by digest |
| 4.4.2 | Server-side build cache no longer reset every deploy by the helper's `--add-host` entries |
| 4.4.4–4.4.5 | **Do not run** — the `coolify` container fails to start (`s6-overlay` permission denied, #12141) |
| 4.4.6 | Fixes the startup failure |
| 4.4.7, 4.3.24, 4.2.1, 4.1.3, 4.0.1 | Same security release on every line (PHP2Shell CVE-2026-109618/109619, cloudflared, Sentinel 1.1.2). No behaviour change in the paths this skill diffs; 4.4.6 → 4.4.7 touches five files |
| 4.5.0 | Compose `scale`/`replicas` > 1 rejected; pre-pull skips services that reuse a built tag (broken since 4.3.19, #11773) and skips entirely under a custom build command; new variables use exact escaping while existing ones stay legacy until deleted and re-added; `POST /enable` removed and more API routes need `deploy`; scheduled tasks only in running containers — and still blind to a container-name prefix; GitHub App webhooks routed by installation; Nixpacks marked deprecated; Rollback lists registry images (not for Compose); Coolify DB backed up before update; Gitea App sources; Traefik 3.7.16 |
| 4.5.0 (found later) | Compose `${VAR}` references no longer replaced by the stored value in the generated compose file (#11794), so legacy-escaped values reach Compose resources' containers — backslashes double, quotes gain backslashes. Breaks regex values such as Drupal's `TRUSTED_HOST_PATTERNS`. Reported as [#12408](https://github.com/coollabsio/coolify/issues/12408), 31 Oct 2026; fixed in 4.6.0 |
| 4.5.1 | Host-side pulls for build servers, services, databases and the proxy use the SSH user's registry login (not the preserve-repository/raw-compose `up`); Compose build skipped when images match the build inputs; `COOLIFY_FQDN` in `.env` host only; `# coolify:` flag directives in the developer view; Dockerfile `HEALTHCHECK` replaced by Coolify's; "Remove from Coolify only" removed; first root account registration limited to ten minutes after start |
| 4.5.2 | 4.5.1's rolling-update retry labels removed (they caused 503s); application commands and configuration visible only to admins and `read:sensitive` |
| 4.5.3 | Required runtime-only `${VAR:?}` no longer fails the Compose build (#12363); existing applications keep their Dockerfile `HEALTHCHECK` |
| 4.6.0 | **#12408 fixed**: legacy variables that the pre-4.5 parser inlined get exact escaping at deploy time, so Compose containers see pre-4.5 values again (no conversion); API deletes need `delete` (added to existing `write` tokens); members and tokens can be scoped to projects, environments or resources; deploy rejected when two building applications share a Docker image name; build secrets kept out of Compose runtime; port-suffixed `SERVICE_URL`/`SERVICE_FQDN` passed to Compose applications; zstd images (Docker 23+ to pull, 24+ required); `COOLIFY_VERSION` dropped from `.env`; update channels; helper moved to its own repo, versions in `upstream.json`; remote commands sent over SSH stdin instead of as an argument |
| 4.7.0 | Webhook pushes cancel older **queued** webhook deployments by default (on for existing applications); `cancel_previous` on `/deploy`; SSH host keys pinned (`SSH_HOST_KEY_CHECKING=warn` by default), Git host keys pinned per application; new keys Ed25519; member access grants checked against servers and team credentials; failing API clients throttled to `429`; previews and rollbacks need more in the API; `{{server.*}}` resolves in Compose; multiline values keep their trailing newline; locks permanent; Compose service names validated; Compose previews get their own project and name aliases; Compose Rollback list restored; scheduled tasks skip without a running container, auto-disable, optional shell; helper trusts the server CA bundle; new database defaults (PostgreSQL 18, Valkey); image scanning; Sentinel 1.1.5 |
| 4.7.1 | Image scans work on self-hosted instances; maintenance mode honours custom labels and wildcard domains. Same day as 4.7.0 — go straight to 4.7.1 |
| 4.7.2 | **Fresh installs can register the first account again** — 4.7.0–4.7.1 checked the setup window's cached timestamp with `is_int()` and Redis returns a string, so the window was always closed; destination Redeploy/Stop limited to the application's servers; scanner memory limit |
| 4.7.3 | Scanner CPU and Syft/Grype time limits; vulnerability list export; root team admins can manage the instance backup |
| 4.7.4 | Previews get production runtime variables without a preview copy again (missing since 4.5.1), if the application has a runtime preview variable and public PR deployments are off; the preview deploy log lists what it does not get; failed backup records pruned after 60 days |
| 4.7.5 | API tokens page 500 on oddly stored scopes; SFTP backup storage over IPv6 |
| 4.7.6 | Security release: PHP 8.4.28, nginx, Node.js, `serversideup/php` 5.1.5; PHP-FPM bound to loopback; dotfiles and backup/config/SQL files return `403` from the `coolify` container |
| 4.7.7 | ~200 fixes. Variables in short-syntax volume host paths resolved (#4222) — **do not run**, it mounted an empty host folder over formerly named volumes; repository `env_file` entries kept, Coolify's `.env` last (#2004); helper falls back to root's docker config on non-root servers (#6398); one source per GitHub App installation, account shown in the picker (#5364); previews keep Compose service names except on shared networks (#6070), deploy the PR's compose file for same-repo member PRs (#5151), and get their own folder under Preserve Repository (#5084); single-line values keep edge spaces (#4734); `.env` in page order (#12523) and duplicate variables deleted; service webhook/API deploys pull latest images (#5318); scheduled tasks pick the serving container in a rolling update (#3520); HTTP health check honours `Expected code` and response text; silent deployments failed after timeout + 10 minutes; IPv6 on new networks; `/api/health` 503 during migrations; Amazon Linux 2 dropped; 60 one-click services moved major versions |
| 4.7.8 | 4.7.7's volume regression fixed: an existing named volume stays mounted while its Persistent Storage entry exists, with a deploy-log warning and **Use the variable path** to switch |
| 4.7.9 | Compose services join only declared networks (#12668); empty `ports`/`volumes` no longer written as `{}` (#12667); Traefik 3.8 default for new proxies; preview Git credentials limited to the application's repository; Laravel and `serversideup/php` security advisories; `upstream.json` keyed by major version |
| 4.7.10 | `POST /deploy` returns the already-queued deployment's uuid (#12686), start/restart `429` on a full queue; proxy ensures only stack and external networks of a service (#12702); cloned services get their file mounts as files (#12700); image scans resolve multi-variable image refs |

### Answered along the way

- **Traefik does infer a port from a multi-port image.** `getPort` sorts the exposed ports numerically and takes the lowest. It does not error and does not guess. See `08-troubleshooting.md` §2.2.
- **An unhealthy container does not fail a deploy.** Observed directly: deployment reported as passed while the application was failing. A green deploy means the containers started.
- **Coolify pulls from two credential contexts** — the helper uses the SSH user's docker config, host-side commands are sudo-wrapped and use root's. The deploy's own `docker compose up` is host-side when the resource preserves its repository or uses raw compose deployment (verified at 4.3.23). See `02-docker-compose.md` §8B.
- **`SERVICE_PASSWORD_<ID>` is 32 characters, not 16.** `Str::password(symbols: false)` with Laravel's default length, unchanged from 4.0.0 to 4.5.0. The upstream docs say 16.
- **The compose pre-pull and `up` commands, and the helper's config mount, are byte-identical between 4.3.23 and 4.4.6.** The 4.4.0 registry feature adds a way to write the file; it does not change who reads it.
- **At 4.5.0 the helper's config mount is still identical**, still omitted silently when the file is missing. The pre-pull command changed only in *which* services it names; it still runs in the helper (or on the main server for build-server deploys), so the credential contexts in `02-docker-compose.md` §8B stand.
- **The 4.5.0 migration comment on exact escaping says re-saved variables convert. They do not** — nothing in the model or the UI clears `uses_legacy_escaping`; only a new record gets exact escaping, which is why the UI says delete and re-add. Another case for checking the tag over the notes.
- **#12024 says existing variables keep the values their containers had. For Compose resources they do not.** A legacy variable's `.env` line is the same from 4.4.7 to 4.5.3. What changed was #11794, in the same release, which stopped the parser inlining the unescaped stored value into the compose file. Found only after a Drupal site went down; neither PR shows the problem on its own. When an escaping or interpolation change ships, check **both** the `.env` writer and what the parser leaves in `environment:`.
- **At 4.5.3 the helper still mounts the SSH user's docker config, or nothing if it is missing.** The only changes are a seccomp mount and a clearer build-server error.
- **At 4.7.1 the credential contexts are still unchanged.** The helper's docker-config mount is the same line with a CA-bundle mount appended; `DOCKER_CONFIG` inside the helper is pinned to `/root/.docker`. `serverDockerConfigPrefix()` is used in the same places (the database start actions moved into a shared trait), so the preserve-repository and raw-compose `up` still pulls as root. The scheduled-task container-name prefix problem from 4.5.0 is also unchanged. GitHub multi-org: still one `installation_id` column, no organization field in the picker, #5364 open.
- **At 4.7.10 the helper's config mount has a fallback; the host-side contexts do not move.** `dockerConfigPath()` (4.7.7) tries the SSH user's `config.json`, then `/root/.docker/config.json` on a non-root server, else omits the mount. `serverDockerConfigPrefix()` is byte-identical to 4.7.5 and the preserve-repository and raw-compose `up` is still unprefixed, so it still pulls as root. The scheduled-task container-name prefix match (`str_starts_with(<name>, <container>-<uuid>)`) is unchanged. GitHub multi-org closed (§5).
- **At 4.7.5 nothing in the credential, Compose or Git-source paths moved since 4.7.1.** Between the tags `ApplicationDeploymentJob` changes only for preview variables and `shared.php` only to keep the instance database out of the database API; `parsers.php`, `docker.php`, `remoteProcess.php`, the Git-source code, the scheduled-task job and `upstream.json` are untouched, and the only migrations add image-scan limits. GitHub multi-org: #5364 still open.
- **4.7.0's escaping change is narrow.** `legacyEnvFileLineIsUnreadable()` now also sends a legacy multi-line JSON value to exact escaping, because the old writer left it unquoted and broke the `.env` file (#8279). No other legacy value changes.
- **At 4.6.0 the credential contexts are unchanged.** The helper's docker-config mount is identical to 4.5.3. `serverDockerConfigPrefix()` is byte-identical and used in the same four places, so the preserve-repository and raw-compose `up` still pulls as root. GitHub multi-org is also unchanged: one `installation_id` column, no organization field in the picker, and #5364 still open.

## 7. What is worth recording

**Something earns a place in this skill if it changes what you would do or recommend.** Not if it is interesting, and not because it was discovered.

- A symptom someone will hit, with a cause and a fix → a row in `08-troubleshooting.md`.
- A rule that changes how a compose file, workflow or variable should be written → the relevant reference, stated as the rule, with only as much mechanism as the rule needs.
- Something that changed once, will not change again, and needs no action → one line in the log above. That is what the log is for.
- Internal structure that changes no action → leave it out, however well understood.

The failure mode this guards against is transcribing the source. A worked example: Coolify's `compose_parsing_version` selects which parser a resource goes through, and the temptation is to document the dispatch. The only part that changes an action is that legacy resources swap `COOLIFY_URL` and `COOLIFY_FQDN` — so that is recorded, in `03-environment-variables.md` §6, and the dispatch is not.

Apply the same test when a finding decays. A bug fixed three releases ago that only ever affected an operation most people never perform has stopped changing anything; it belongs in the log, or nowhere.

## 8. Where the output goes

- **Findings that generalise** — this skill, as a PR. Update the version anchor in `SKILL.md` in the same change.
- **Anything about specific servers** — which host runs what, which user holds which registry login, instance versions — belongs in private notes. This repository is public.
- **Something checked and found unchanged** is worth recording too. "Still no multi-org support at 4.3.23" is the answer to a question that would otherwise be asked again.
