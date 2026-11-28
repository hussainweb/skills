# Coolify Architecture and Version Discipline

## 1. Why version discipline comes first

Coolify 4 was in beta (`4.0.0-beta.1` … `4.0.0-beta.4xx`) for roughly two years and only reached stable `4.0.0` on **27 April 2026**. The stable line has moved quickly since:

| Version | Released | Notable |
| --- | --- | --- |
| 4.0.0 | 27 Apr 2026 | First stable release |
| 4.1.x | May–Jun 2026 | 4.1.2 on 4 Jun 2026 |
| 4.2.0 | 21 Jul 2026 | **Breaking:** API state-changing endpoints POST-only; Member role read-only |
| 4.3.0 | 12 Aug 2026 | **Breaking:** compose proxy router naming; UI redesign; Traefik 3.7 |
| 4.3.2 | 13 Aug 2026 | Stable at first writing |
| 4.3.15 | 3 Sep 2026 | **Behaviour change:** domain ports moved out of `fqdn` into `domain_port_overrides`; restart limits introduced with a default of 10 |
| 4.3.19 | 10 Sep 2026 | **Behaviour change:** Sentinel mandatory on regular servers; compose images pulled *before* the old containers stop |
| 4.3.22 | 18 Sep 2026 | **Breaking:** host-path persistent volumes removed from UI and API. **Do not run this version** — see below |
| 4.3.23 | 18 Sep 2026 | Fixes the 4.3.22 health-check regression, 96 minutes later |
| 4.4.0 | 6 Oct 2026 | **Behaviour change:** registry logins in the UI and API; generated container names and `coolify.*` labels renamed; variable-name validation; proxy no longer re-attached to networks hourly; `coolify-realtime` container gone; `read:sensitive` API ability for logs |
| 4.4.4–4.4.5 | 7–9 Oct 2026 | **Do not run** — the `coolify` container fails to start (`s6-overlay … Permission denied`, [#12141](https://github.com/coollabsio/coolify/issues/12141)) |
| 4.4.6 | 9 Oct 2026 | Fixes the 4.4.4 startup failure |
| 4.4.7, 4.3.24, 4.2.1, 4.1.3, 4.0.1 | 21 Oct 2026 | **Security release on every v4 line** — PHP 8.4.27 for PHP2Shell (CVE-2026-109618/109619), cloudflared, Sentinel 1.1.2. Lines before 4.4 update with `curl -fsSL https://cdn.coollabs.io/coolify/patch.sh \| sudo bash`; upstream recommends 4.4.7 or later, since other security fixes were not backported |
| 4.5.0 | 23 Oct 2026 | **Breaking:** compose `scale`/`replicas` > 1 rejected; `POST /enable` removed; more API routes need `deploy`. **Behaviour change:** pre-pull skips locally built images; new variables pass exact values |
| 4.6.0 | 2 Nov 2026 | **Breaking:** API deletes need the `delete` ability. **Fixes** the 4.5.0 legacy-escaping regression on Compose resources ([#12408](https://github.com/coollabsio/coolify/issues/12408)). Per-project and per-resource access for members and tokens; update channels; deploys rejected when two applications build the same Docker image name |
| 4.7.0, 4.7.1 | 9 Nov 2026 | **Behaviour change:** webhook pushes cancel older queued webhook deployments by default; server and Git SSH host keys pinned; failing API clients throttled. 4.7.1 fixes image scans on self-hosted instances. **On a fresh install the first account cannot be registered** (fixed in 4.7.2) |
| 4.7.2–4.7.5 | 9–10 Nov 2026 | **Fixes:** first-account registration on fresh installs (4.7.2); previews get production runtime variables that have no preview copy again, missing since 4.5.1 (4.7.4). Otherwise image-scan limits and exports, backup fixes |
| 4.7.6 | 19 Nov 2026 | **Security release** — PHP 8.4.28, nginx, Node.js CVEs upstream; PHP-FPM bound to loopback |
| 4.7.7 | 25 Nov 2026 | **Behaviour change:** variables in a short-syntax Compose volume's host path resolve; repository `env_file` entries reach containers; the helper falls back to root's registry login on non-root servers; each GitHub App installation gets its own source; previews keep Compose service names. **Do not run** — the volume change mounts an empty folder where a named volume was (fixed in 4.7.8) |
| 4.7.8 | 25 Nov 2026 | Fixes the 4.7.7 volume regression |
| 4.7.9 | 26 Nov 2026 | **Behaviour change:** a Compose service joins only the networks it declares; new proxies default to Traefik 3.8. **Security:** Laravel and `serversideup/php` advisories; preview Git credentials limited to the application's repository |
| 4.7.10 | 28 Nov 2026 | `POST /deploy` returns the deployment already queued for the commit; start and restart answer `429` when the queue is full |

The practical consequence: **"Coolify 4" is not a usable version identifier**, and material written before mid-2026 — including most blog posts, most forum answers, and most of a language model's recalled knowledge — describes the beta era. Recalled details about schema columns, API verbs, generated labels and UI locations are frequently wrong.

This is not hypothetical. A query written against `applications.is_container_label_escape_enabled` failed outright — the column is real, but it lives on `application_settings` and `services`, not `applications`:

```
ERROR:  column "is_container_label_escape_enabled" does not exist
```

The real columns had to be found by introspection. Assume the same of anything else recalled rather than checked.

## 2. Establishing the running version

Three independent ways, in order of convenience:

```sh
# 1. Every Coolify-managed container records it as a label
docker inspect <container> --format '{{index .Config.Labels "coolify.version"}}'

# 2. The API
curl -fsS -H "Authorization: Bearer $COOLIFY_API_TOKEN" https://<coolify-host>/api/v1/version

# 3. The UI — under the logo in the sidebar
```

Dump a container's full label set when you need more context:

```sh
docker inspect <container> --format '{{range $k,$v := .Config.Labels}}{{$k}}={{$v}}
{{end}}' | sort
```

## 3. Recent breaking changes worth checking for explicitly

### 4.2.0 — state-changing API endpoints require POST

`GET` on these now returns `405 Method Not Allowed`:

```
/deploy                     /servers/{uuid}/validate
/enable (removed in 4.5.0)  /applications/{uuid}/{start,restart,stop}
/disable                    /databases/{uuid}/{start,restart,stop}
                            /services/{uuid}/{start,restart,stop}
                            /services/{uuid}/applications/{app_uuid}/{start,restart,stop}
```

**This silently breaks older CI pipelines.** A deploy step written as `curl -fsSL "$COOLIFY_WEBHOOK_URL"` issues a `GET` and worked up to 4.1.x. Against 4.2.0+ it fails. Every deploy trigger must send `POST`:

```sh
curl -fsS -X POST -H "Authorization: Bearer $COOLIFY_API_TOKEN" "$COOLIFY_WEBHOOK_URL"
```

Verified against the shipped OpenAPI spec: `/deploy` declares only `post`.

### 4.2.0 — Member role is read-only

Team members with the **Member** role can view resources and configuration but can no longer create, update, delete, deploy, start or stop anything. Anyone who still needs write access must be promoted. Check this before diagnosing "the deploy button does nothing".

### 4.3.0 — compose proxy router names changed

Router names for Compose services whose names contain dots or hyphens now use a stable suffix. Any custom Traefik reference to the previous router names must be updated. The same release also fixed compose domain and environment-variable handling for such service names — a good reason to keep service names simple and lowercase (`web`, `worker`, `redis`) rather than `web.api` or `redis-cache-1`.

### 4.3.0 — deploy confirmation dialogs removed

Deploy, redeploy and force-deploy fire immediately when selected. Assume a click is a deploy.

### 4.3.15 — domain ports moved into a separate override map

On save, the port is stripped out of the domain and stored alongside it, and the label generator reads it from there:

```
fqdn "https://host:8080"  →  fqdn "https://host" + domain_port_overrides {"https://host": 8080}
```

Three consequences:

- **A portless domain no longer means "no port configured."** Check `domain_port_overrides` before concluding anything from the domain string alone.
- **Entering `https://host:8080` still works as input**, but the domain will read back portless and the port appears in its own UI field. Someone who expects the port to persist in the URL will think the edit did not take.
- **It converts lazily.** Both shapes coexist until each resource's domain is next saved. There is no bulk migration.

4.3.16 and 4.3.18 extended this to Compose: proxy labels now use **each service's own configured ports**, with the application port only as a fallback, and multi-service Compose domains no longer inherit the application port. A Compose service domain that had no explicit port may now resolve to a different container port than it did before.

### 4.3.19 — Sentinel is mandatory on regular servers

The enable/disable setting is **read-only in both the UI and the API**. Migration `enable_sentinel_for_existing_regular_servers` switches it on for every server that is reachable, usable, not force-disabled, not a build server and not Swarm. Sentinel itself went 0.0.22 → 1.0.1, and 4.3.22 added real-time sync status. A server where Sentinel had been deliberately disabled will have it back on after the upgrade, and it cannot be turned off again.

### 4.3.22 — host-path persistent volumes removed

Host-path configuration is gone from the UI **and** the API; a request carrying `host_path` is now rejected. Scope matters and the release note does not state it: the column still exists on `local_persistent_volumes` and is still consumed at deploy time, so **existing bind mounts keep deploying** — they simply cannot be created or edited through those routes any more. Bind mounts declared in your own `docker-compose.yml` are unaffected, since those come from the file. Any automation that `PATCH`es storage with `host_path` breaks.

### 4.3.15 — `COOLIFY_FQDN` / `COOLIFY_URL` with multiple domains

Before 4.3.15, with more than one domain, **everything after the first was silently dropped**. Fixed in [#11527](https://github.com/coollabsio/coolify/pull/11527). If you have a multi-domain application, the value these variables carry changed.

Separately, and still true: on `compose_parsing_version` 1 or 2 the two variables are **swapped** relative to 3+ — the legacy path puts the bare host in `COOLIFY_URL` and the scheme-qualified URL in `COOLIFY_FQDN`. Pinned by test, so do not expect it to be quietly corrected.

### 4.3.22 only — a healthy container fails its own deployment

**Skip 4.3.22.** It was Latest for 96 minutes before 4.3.23 replaced it, so few instances will have caught it, but the failure is severe and its signature is confusing.

4.3.22 stopped trimming saved command output, so the health-check wait loop never recognises `healthy`: it exhausts every retry and the deploy is treated as unhealthy — while the container is, in fact, healthy. The same bug broke Nixpacks type detection, the commit message recorded against a deployment, and the check that decides whether a file-storage mount is a directory or a file. 4.3.23 fixes it.

Only resources whose health check Coolify waits on are affected, which for Compose resources is most of them (§7 of `02-docker-compose.md`: they inherit the image's `HEALTHCHECK`).

### 4.4.0 — registry logins moved into Coolify

Each server has a **Registries** tab (and `GET`/`POST`/`DELETE /servers/{uuid}/registries`, plus `POST …/registries/{registry}/check`). Login runs `docker --config "$HOME/.docker" login` over the server's SSH session, so it writes **the same file the helper mounts** — the SSH user's — and the token is not stored in Coolify. Two consequences on a non-root server: the command is sudo-wrapped, so the file (and `~/.docker` itself, if it did not exist) is created **as root** inside the SSH user's home, and a later hand `docker login` as that user then fails to write it; and the "used by" column only knows applications with a Docker image name set, so a Compose resource pulling `image:` from a registry is **not** listed as needing it. The check endpoint is the right verification; `07-github-actions-deployment.md` §2.

### 4.4.0 — generated container names and labels changed

Generated names are `<prefix-or-uuid>-<ISO 8601 timestamp>` (`shop-api-20260908T141530`), and Compose services get `<service>-<prefix-or-uuid>-<timestamp>`; the prefix is `custom_container_name_prefix` in the application's container settings, optional, slugified, unique per server. A **custom container name** now means **consistent naming**, which gives up rolling updates — and the upgrade migration switched consistent naming **on** for every application that had a stored custom name with the setting off, so those applications now stop before they start. If deploys gained downtime at 4.4.0, that is why: clear the custom name and use the prefix instead — **unless the resource runs Scheduled Tasks and has more than one container** (§3, 4.5.0: a prefix hides the containers from the task runner). Containers are labelled `coolify.applicationUuid` / `coolify.serviceUuid` / `coolify.databaseUuid` instead of the numeric-ID labels; existing containers gain the new labels on their next deploy.

### 4.4.0 — the proxy is no longer re-attached to networks hourly

Coolify used to reconnect `coolify-proxy` to every Docker network on the hour and on server checks. Now it connects it only when a destination is created, when a resource is deployed, and when the proxy starts or restarts. A missing attachment therefore **persists** until you redeploy the resource or restart the proxy; it no longer heals itself within the hour.

### 4.4.0 — variable names are validated

Names must match `[A-Za-z_][A-Za-z0-9_.]*`. An existing runtime-only variable with another name (`my-var`) still deploys, with a warning and a suggested name; an invalid **build-time** name stops the image build. `03-environment-variables.md` §1.

### 4.4.0 — smaller changes that alter an action

- **`coolify-realtime` is gone.** Realtime runs on Laravel Reverb inside the `coolify` container. Do not diagnose a missing `coolify-realtime` container as a fault.
- **Reading logs through the API needs `read:sensitive`** (`/applications/{uuid}/logs` and the database and service equivalents); `/deployments/{uuid}` still needs only `read`, so CI polling is unaffected. `instant_deploy` needs `deploy`.
- **Server roles.** A server can be *Deployments only*, *Builds only* or both (`server_role` in the API; `is_build_server` still works). A deployments-only server refuses to build and the application needs a Docker image name — except Docker Image and **Docker Compose** applications, which are exempt and still build where they deploy.
- **Multiple servers per application:** additional servers must run the same proxy as the primary and always pull the image the primary pushed; Docker Compose applications and persistent volumes can no longer be combined with multiple servers.
- **Traffic analytics** is a per-server toggle, off by default, and **enabling it restarts the proxy**. Caddy resources need a redeploy afterwards.
- **New volume mounts are named volumes**; existing bind mounts keep their paths, read-only in the UI (continuing 4.3.22).
- **Non-root servers:** several paths that failed when the SSH user could not write `/data/coolify` or enter the proxy directory were fixed, and pipes inside quoted strings (Docker `--format` templates) are no longer rewritten with `sudo`. Coolify now writes files with `sudo tee` over stdin.
- **The Traefik dashboard router** is no longer emitted in new proxy configurations and was removed from saved ones; restart the proxy to apply.

### 4.4.2 — server builds finally keep their layer cache

Up to 4.4.1 the helper's `--add-host` entries changed on every deploy and invalidated the Docker build cache, so a build-on-server deploy was effectively always cold ([#11781](https://github.com/coollabsio/coolify/pull/11781)). Re-measure before optimising a Dockerfile for a cache that only started working at 4.4.2.

### 4.5.0 — Compose `scale` and `replicas` above 1 are rejected

The parser now fails the deploy for any service with `scale` or `deploy.replicas` greater than 1, for applications and one-click services alike. It never worked: Coolify sets a `container_name` on every service, and Compose will not start a second container with the same name. Declare each instance as its own service (`worker1`, `worker2`), sharing a YAML anchor for the environment.

### 4.5.0 — the pre-pull skips locally built images, and custom build commands

The 4.3.19 pre-pull ran `docker compose pull --ignore-buildable`, which only skips services that carry `build:` themselves. A service that **reuses the tag of a built image** — exactly the "one `build:` per image tag" pattern in `02-docker-compose.md` §3 — was pulled too: an unqualified local tag failed the deploy with `pull access denied`, and a registry-qualified tag silently replaced the fresh build with the older registry copy ([#11773](https://github.com/coollabsio/coolify/issues/11773)). Affects 4.3.19–4.4.7; fixed in 4.5.0, which pulls only services whose image comes from neither a `build:` nor another service's build.

4.5.0 also **skips the pre-pull entirely when the resource has a custom build command** (without a build server), because such a command can build images Compose does not know about. For a resource that has a custom build command *and* pulls registry images, the pre-4.3.19 stale-`latest` problem is back — `02-docker-compose.md` §8B.

### 4.5.0 — new variables reach the container exactly as entered

Variables now reach the container with no added escaping: up to 4.4.x Coolify backslash-escaped quotes and backslashes (and quoted literal and multiline values), so the container could see a value with extra backslashes or quotes ([#12024](https://github.com/coollabsio/coolify/pull/12024)). The upgrade marks **every existing variable** as legacy, and they keep the old escaping; only variables **created** on 4.5.0+ use exact values. Editing an existing variable does not convert it — the UI shows an **Old escaping** warning on any variable whose value differs, and the fix is to delete and re-add it, then restart. If that value is a database password, change it in the database too.

**On 4.5.x, for Docker Compose resources, the upgrade does change what containers see, despite #12024's promise. Fixed in 4.6.0 (below).** Up to 4.4.7 the parser wrote a variable's *stored, unescaped* value straight into the generated compose file's `environment:` when the reference had a default or used another name (`FOO=${FOO:-}`, `BAR=${FOO}`, `BAR=$FOO`), and that inlined value beat the `.env` file. A plain `FOO=${FOO}` was left as a reference and read the escaped `.env` value even then. 4.5.0 stopped rewriting the compose file ([#11794](https://github.com/coollabsio/coolify/pull/11794), "preserve environment variable semantics"), so `${VAR}` is now interpolated by Compose from the `.env` file — where a legacy variable is written backslash-escaped and unquoted, which Compose takes verbatim. A value the container used to receive as `^example\.com$` now arrives as `^example\\.com$`; `it's` becomes `it\'s`. Nothing in the deploy log shows it. Values without `\`, `'`, `"`, tab or CR are unaffected, which is why most of a stack keeps working. Verified by reading both tags and by feeding Compose v5.6 the `.env` lines each path writes. Reported as [#12408](https://github.com/coollabsio/coolify/issues/12408).

The **Literal** flag still matters under exact escaping: a non-literal value still allows Compose `$VAR` interpolation. `03-environment-variables.md` §5.

### 4.5.0 — API abilities

- `POST /api/v1/enable` is gone. `/disable` remains.
- Tokens need the **`deploy`** ability, not only `write`, to execute scheduled tasks, restart the proxy, change Sentinel or log drains, log in to a server registry (`POST /servers/{uuid}/registries`), run Docker cleanup, import a server, and delete applications, databases, services or previews.
- Backup execution messages are hidden unless the token has `read:sensitive` or `root`.
- `/deploy` and `/deployments/{uuid}` are unchanged — a CI token with `deploy` and `read` keeps working.

### 4.5.0 — Scheduled Tasks and container name prefixes

Scheduled tasks now run only in **running** containers (a stopped container from a rolling update was a candidate before) and skip a run while the previous run is still going.

Read in source at 4.5.0, not observed on a running instance: the task runner finds a Compose service's container by the name prefix `<service>-<resource-uuid>`, or takes the only container if there is just one. A **`custom_container_name_prefix`** (4.4.0) replaces the UUID in the generated name, so on a resource with more than one container the task matches nothing and fails with `No valid container was found. Is the container name correct?`. Do not set a prefix on a resource that runs scheduled tasks. Present since 4.4.0.

### 4.5.0 — smaller changes that alter an action

- **Coolify backs up its own database before an update**, on by default (`is_backup_before_update_enabled`).
- **Rollback can pull registry images** of the last ten successful deployments — but only for applications with a Docker image name set, and **not for the Docker Compose build pack**. For Compose, rollback is still repointing the image tag (`07-github-actions-deployment.md` §1). 4.5.0 also emptied a Compose application's Rollback list; 4.7.0 restores it, listing the commit images Coolify built on the server.
- **Gitea App sources** join GitHub and GitLab; GitLab can deploy from one system hook rather than a webhook per project.
- **Plaintext secrets encrypted at rest** (Git-source and server-setting secrets, among others). A query against Coolify's Postgres that read one of those columns now returns ciphertext.
- **One-click services connect to the predefined network before their containers start** (not after, where a crash-looping container silently missed the connect). Applications are unchanged.
- **Traefik 3.7.16** (and 2.11.60).

### 4.5.1 — host-side pulls read the SSH user's registry login, partly

Host-side pulls that run through `sudo` now get `DOCKER_CONFIG="$HOME/.docker"`, expanded by the SSH user's shell before `sudo` resets `HOME`, so they use the login the Registries tab writes ([#12216](https://github.com/coollabsio/coolify/pull/12216)). Covered: build-server deploys (the pre-pull and `up --pull always`), image pulls on additional servers, the registry fallback check, one-click service start and deploy, standalone database start, and the proxy. **Not covered at 4.7.1:** an application deploy's `docker compose up -d` when the resource preserves its repository or uses raw compose deployment — it still runs as root without the prefix, so `pull_policy: always` still breaks there. `02-docker-compose.md` §8B.

### 4.5.1–4.5.3 — smaller changes that alter an action

- **Compose builds are skipped when the images already match the build inputs**, so a runtime-only variable change no longer rebuilds. A build secret change does rebuild.
- **`COOLIFY_FQDN` in the `.env` file is host only** — paths and ports stripped ([#12245](https://github.com/coollabsio/coolify/pull/12245)).
- **Developer view flags.** A `# coolify: literal` (or `buildtime`, `runtime`) line above a variable in the developer view sets its flags ([#12349](https://github.com/coollabsio/coolify/pull/12349)).
- **A required runtime-only variable (`${KEY:?}`) failed the Compose build** with `required variable … is missing a value` on 4.5.0–4.5.2, because the build's `.env` did not hold it ([#12363](https://github.com/coollabsio/coolify/issues/12363)). 4.5.3 passes those values to the build's interpolation without making them build arguments.
- **Dockerfile `HEALTHCHECK`:** 4.5.1 replaced it with Coolify's healthcheck when that was enabled; 4.5.3 keeps it for existing applications.
- **"Remove from Coolify only" is gone** from service deletion; a normal delete works with the server unreachable, and the API rejects `delete_from_coolify_only` with 422.
- **The first root account** can only be registered within ten minutes of Coolify starting (self-hosted). Restart Coolify to reopen the window.
- **Application commands and configuration** are visible only to team admins and owners, and to tokens with `read:sensitive` (4.5.2).
- 4.5.1's rolling-update proxy retry labels caused 503s on the first rolling update after saving settings; 4.5.2 removed them, so proxy labels are as in 4.5.0.

### 4.6.0 — legacy variables on Compose resources get their pre-4.5 values back

4.6.0 does not convert legacy variables; `uses_legacy_escaping` stays set. Instead, at deploy time, a legacy variable uses exact escaping wherever the pre-4.5 parser inlined it: a reference with a default or under another name, or a reference inside such a default, in a Compose application (not raw compose deployment) or a one-click service ([`5cf1abc0f`](https://github.com/coollabsio/coolify/commit/5cf1abc0f)). The container gets the value as typed again, and the **Old escaping** warning goes away for those variables. A legacy Literal or multiline value containing a `'`, which wrote an `.env` line Compose could not parse, also switches to exact escaping.

What still carries legacy escaping is what always did: a plain `FOO=${FOO}` reference, and Dockerfile, Nixpacks and Railpack applications. The warning still shows on those, and delete-and-re-add is still how to get exact values. So:

- **From 4.4.x, upgrade straight to 4.6.0.** Nothing changes for Compose containers.
- **On 4.5.x with a variable already deleted and re-added**, it is on exact escaping and stays correct.
- **On 4.5.x with a value edited to cancel the doubling** (backslashes removed by hand), 4.6.0 passes the edited value through as typed, so it breaks again. Restore the intended value.

### 4.6.0 — API and access

- **Every delete through the API or the MCP server needs the `delete` ability** (or `root`). The migration added `delete` to every existing token that had `write`, so existing tokens keep working. A token created on 4.6.0 with `write` alone gets `403` on deletes.
- **Members and tokens can be limited to selected projects, environments or resources**, at the levels read, read sensitive, deploy, write, delete and root. Existing members and tokens keep team-wide access (the new `access` and `scopes` columns are null). A CI deploy token can now be scoped to the one resource it deploys.
- **Tokens can be paused, edited and rolled.** A paused token cannot authenticate, which looks the same as a revoked one from CI.
- Locked variable values are hidden in `GET /resources` and `GET /projects/{uuid}/{environment}` too. Registry check and logout need `deploy`, like login.

### 4.6.0 — smaller changes that alter an action

- **A deploy fails when another application in the team builds the same Docker image name.** Both would push the same tags, so one could run the other's image. Only applications that build and push count (Dockerfile, Nixpacks, Railpack, static); Docker Image and Docker Compose applications are exempt. Staging and production built from one repository each need their own image name.
- **Build secrets no longer leak into Compose runtime.** Up to 4.5.3 the helper container held build-secret values in its process environment, which Compose prefers over `--env-file`, so `docker compose pull` and `up` gave containers those values instead of the runtime `.env` ones. 4.6.0 unsets them first. Build secrets also get the stored value now, without the `.env` file's quotes.
- **Port-suffixed `SERVICE_URL_<NAME>_<PORT>` and `SERVICE_FQDN_<NAME>_<PORT>` reach Compose applications**, at runtime and build time and for previews.
- **The Compose default of a bare reference is stored** for one-click services, so services such as Umami start again.
- **Images are compressed with zstd.** Pulling Coolify needs Docker Engine 23.0+, and Coolify requires 24.0. Check old servers before upgrading.
- **The Coolify version comes from the image alone.** The upgrade removes `COOLIFY_VERSION` from `/data/coolify/source/.env`, so a version pinned there no longer holds. Use a custom tag on the update channel instead.
- **Update channels:** stable (default), preview, nightly or a custom tag, on the update page or with `php artisan app:update-channel`.
- **The dashboard domain routes only Reverb's `/app/` WebSocket path**, so `/apps` no longer reaches the Reverb HTTP API.
- **The helper image now lives in [coollabsio/coolify-helper](https://github.com/coollabsio/coolify-helper)**, and the helper, Sentinel and Traefik versions are pinned in `upstream.json` (helper 1.0.19, Sentinel 1.1.3, Traefik 3.7.16 at 4.6.0).
- **Helper cleanup removes only finished deployments' helpers**; it used to kill the helpers of running backups, imports and file browsers.
- Docker Desktop on Windows is no longer supported.

### 4.7.0 — the deploy queue

- **A webhook push cancels the application's older queued webhook deployments**, on by default for every existing application (`is_auto_cancel_queued_deployments_enabled` defaults to true). Only the latest commit builds. Per application, pull request and server. Manual, API, restart and rollback deployments are never cancelled. An opt-in setting also stops an older webhook deployment that is still building. Turn it off under Advanced → Deployment where every commit must deploy.
- **`cancel_previous` on `/api/v1/deploy`** (`none`, `queued`, `building`; default `none`) does the same for webhook, API and MCP deployments (`07-github-actions-deployment.md` §7).
- **MCP deploys queue** behind a deployment in progress like the API does, and a deploy of the commit already deploying is skipped. A rolling update removes only the containers that ran before it started.
- **Build-server concurrency limits are honoured**: each build counts on the server that runs it.

### 4.7.0 — SSH, access and the API

- **Server SSH host keys are pinned on first connection.** `SSH_HOST_KEY_CHECKING` is `warn` by default — a changed key notifies the team but still connects — or `enforce`, which refuses until an admin trusts the new key on the server's **Security** page, or `off`. Enforcement can also be set per server. Git hosts' keys are pinned per application across deploys.
- **New SSH keys are Ed25519**; new RSA keys 4096-bit (GitHub rejected 2048-bit deploy keys). Private keys are validated more strictly and can be rotated across every server that uses them.
- **Members with access grants** need access to the server too: a new, cloned or migrated resource needs a server they can use, localhost needs an instance admin, and server lists show only usable servers. Team private keys, GitHub and Gitea Apps need team-wide write. API responses for applications, databases and services include server data only for tokens that cover the whole team.
- **Token limits apply to more checks**, and a token or IP that fails 30 requests a minute gets `429` (`API_FAILED_REQUEST_RATE_LIMIT`).
- **API changes that touch previews and rollbacks need more**: opening a preview, changing its URL, Git type or tag, or choosing a commit needs `write`; a `deploy` token can only redeploy an existing preview. A rollback must target a listed rollback image or a successful production deployment. `git_repository` and `/deploy`'s `docker_tag` are validated like the UI.
- **The cloud provider token API** is limited to team admins and owners (`403` otherwise). Resend settings move to `resend_from_address` and `resend_from_name`.

### 4.7.0 — smaller changes that alter an action

- **Server shared variables (`{{server.*}}`) resolve in Docker Compose**; their values are redacted in the rendered file.
- **Multiline values keep their trailing newline**, and **locked variables stay locked** (`03-environment-variables.md` §5). A legacy multi-line JSON value — which wrote an unquoted, unreadable `.env` line (#8279) — switches to exact escaping.
- **Compose service names** must match Docker's container-name rule (`02-docker-compose.md` §3).
- **Compose previews get their own Compose project** (`<uuid>-pr-<n>`) and each service's original name as a network alias, so services in a preview reach each other by name. `COOLIFY_BRANCH` is `pull/<n>/head` everywhere in a preview.
- **`--add-host` on build servers** leaves out preview containers, the deployment server's hosts and short-lived helpers, so a preview no longer invalidates the build cache. A per-application setting (`include_network_hosts_in_build`, on by default) drops network hosts from the build entirely.
- **A deleted volume stays deleted** when the image declares `VOLUME` at its path: containers still mounting it are removed before the new ones start. Renaming a persistent volume asks for confirmation, because the new name is a new, empty volume.
- **A one-click service `Restart` pulls missing images before stopping**, and fails without stopping if a pull fails (#12485).
- **Services removed from a one-click service's compose** show `Not in Compose file` instead of `Exited`; their settings are kept for a re-add.
- **Dockerfile `HEALTHCHECK` options are parsed as Docker reads them**, from the stage actually built.
- **The helper trusts the server's CA bundle**, so builds behind a TLS-inspecting proxy work.
- **New databases default to** PostgreSQL 18, MongoDB 9, MySQL 9.7, MariaDB 12.3, ClickHouse 26.8, and Valkey 9 for Redis. Existing databases keep their image.
- **Scheduled tasks** skip runs with no running container, disable themselves after sustained failure, and can run without a shell (`05-php-applications.md`, Scheduler).
- **Image vulnerability scanning** (Syft and Grype, on the server, opt-in per server and application) with an optional deploy gate. On 4.7.0 scans fail on self-hosted instances (scanner templates missing from the image); fixed in 4.7.1.
- **SFTP, FTPS and WebDAV backup storages**, and `skip_tls_verification` on S3 storages.
- **Caddy keeps WebSockets open** across configuration reloads.
- **Sentinel 1.1.5**; Sentinel reads its token from an env file. Helper 1.0.19 and Traefik 3.7.16 unchanged.

### 4.7.2–4.7.5 — fixes that alter an action

- **The first root account could not be registered on a fresh 4.7.0 or 4.7.1 install.** 4.7.0 stored the ten-minute setup window's closing time in the cache and checked it with `is_int()`, but Redis returns it as a string, so the window was closed from the moment Coolify started — and restarting, the 4.5.1 advice, did not reopen it. Fixed in 4.7.2 (`aa016e685`). Install 4.7.2 or later.
- **Previews get production runtime variables again.** From 4.5.1 to 4.7.3 a preview deployment got only its own preview variables; a production runtime variable with no preview copy was missing from the preview container. 4.7.4 (`c49d9f623`) passes those again, with two conditions read in the tag: the application must have **at least one runtime preview variable**, and **public PR deployments must be off** — with them on, a preview can run a fork's code and never gets production values. Each preview deployment now logs, as a warning, the variables it does not get. Previews deployed before 4.5.1 keep the production values they had.
- **Destination `Redeploy` and `Stop`** act only on servers and networks the application uses (4.7.2, security fix).
- **Image scanning** gets per-server memory, CPU and Syft/Grype time limits (`image_scan_memory_mb`, `image_scan_cpus`, `image_scan_syft_timeout`, `image_scan_grype_timeout`; default memory 1 GB, Grype 10 minutes) and an export of the vulnerability lists (4.7.2–4.7.3). Large images that failed to scan on 4.7.1 should scan after raising these.
- **Failed database backup records** older than 60 days are deleted by the daily cleanup (4.7.4). SFTP backup storages connect over IPv6 (4.7.5).
- Helper, Sentinel and Traefik versions unchanged from 4.7.1.

### 4.7.7–4.7.10 — changes that alter an action

4.7.7 is a release of roughly two hundred fixes, many to long-open issues. The ones that change what to write or do, checked against the tags:

- **Variables in a short-syntax volume's host path resolve** ([#4222](https://github.com/coollabsio/coolify/issues/4222)). Up to 4.7.6 `${DATA}/config:/config` silently became a named volume; from 4.7.7 the host path is the variable's value, or its `${VAR:-default}`, and a variable with neither stops the parse. 4.7.7 then mounted an empty host folder in place of the volume that held the data. **4.7.8** keeps the old named volume while its **Persistent Storage** entry exists, warns in the deploy log, and shows the variable's path on the entry (`variable_fs_path`); **Use the variable path** switches on the next deploy, after you copy the data. See `02-docker-compose.md` §6.
- **Repository `env_file` entries reach the containers** ([#2004](https://github.com/coollabsio/coolify/issues/2004)). Coolify's `.env` comes last, so its variables win. A relative path is read from the compose file's directory; a file not in the repository (a gitignored `.env.local`) is skipped with a warning.
- **The helper falls back to root's registry login** on a non-root server when the SSH user has no `~/.docker/config.json` ([#6398](https://github.com/coollabsio/coolify/issues/6398)) — the same order the host-side pulls already used. Below.
- **GitHub Apps installed on several accounts** ([#5364](https://github.com/coollabsio/coolify/issues/5364)): installing the App on another account or organization from Coolify now adds a new source for that installation (a copy of the App's settings), instead of replacing the first source's installation and cutting off its repositories. The repository picker shows each source's account. `09-tracking-releases.md` §5.
- **Previews keep the Compose service names** ([#6070](https://github.com/coollabsio/coolify/issues/6070)); each preview still gets its own project, network and container names. On a shared network (**Connect to Predefined Network**, or a network with `name:` or `external:`) services are still renamed `<name>-pr-<id>`; use `${SERVICE_NAME_<SERVICE>}` as a hostname there. A same-repository preview with **PR deployment access** set to members only deploys **the pull request's compose file** ([#5151](https://github.com/coollabsio/coolify/issues/5151)), and each preview has its own folder with **Preserve Repository** on ([#5084](https://github.com/coollabsio/coolify/issues/5084)).
- **Single-line variable values keep leading and trailing spaces** ([#4734](https://github.com/coollabsio/coolify/issues/4734)); only surrounding line breaks are trimmed. Stored values are unchanged; the `Value` field warns about edge spaces.
- **`.env` follows the order of the Environment Variables page** unless `Alphabetical` is on ([#12523](https://github.com/coollabsio/coolify/issues/12523)), so a variable can reference one above it. The upgrade also deletes duplicate variables (same key, resource and preview flag), keeping the newest copy that has a value.
- **Webhook and API deploys of a one-click service pull the latest images**, as the Deploy button does ([#5318](https://github.com/coollabsio/coolify/issues/5318)).
- **Scheduled tasks of a non-Compose application run in the serving container** during a rolling update ([#3520](https://github.com/coollabsio/coolify/issues/3520)). The container-name-prefix problem (4.5.0, above) is unchanged.
- **The UI HTTP health check honours `Expected code`** ([#2218](https://github.com/coollabsio/coolify/issues/2218)) — in addition to 2xx/3xx, not instead of it — and `Expected response text`. `HEAD` and self-signed HTTPS checks work.
- **A deployment with no log output for the server's deployment timeout plus 10 minutes is failed** and the queue moves on ([#6579](https://github.com/coollabsio/coolify/issues/6579)). `/api/health` answers `503` until migrations finish.
- **New `coolify` and destination networks get IPv6** when Docker can allocate it, so IPv6 visitors' addresses are no longer the gateway's ([#3436](https://github.com/coollabsio/coolify/issues/3436)). Existing networks are not changed.
- **4.7.9: a Compose service joins only the networks it declares**, plus the stack network ([#12668](https://github.com/coollabsio/coolify/issues/12668)). Before, every service joined every top-level network. A service that reached another stack only because some *other* service declared the shared network loses that route; declare it on each service that needs it — or, better, use **Connect to Predefined Network** (`04-shared-infrastructure.md` §3).
- **4.7.9: new proxies default to Traefik 3.8**; existing proxies keep their saved image and are offered 3.8 in the update notice. `upstream.json` changed shape (per-major entries); helper 1.0.19 and Sentinel 1.1.5 unchanged; Traefik 3.7.20.
- **4.7.10: `POST /api/v1/deploy` returns the uuid of the deployment already queued or running** for that commit, instead of one that never exists ([#12686](https://github.com/coollabsio/coolify/issues/12686)). Start and restart answer `429` when the queue is full.

### The helper takes the SSH user's docker config — then root's (4.7.7+), or none — and 4.3.19 made it bite

**The registry-auth behaviour itself is long-standing, not a 4.3.19 change.** `ApplicationDeploymentJob` resolves the server's home directory over SSH and mounts `$HOME/.docker/config.json` into the helper container — **and if that file does not exist, it starts the helper with no config mount at all, so every registry pull is anonymous.** No warning is logged.

Verified line-for-line identical at **v4.1.2, v4.3.2, v4.3.18, v4.3.19, v4.3.22, v4.4.6 and v4.5.0**, and the config mount unchanged through **v4.7.5** (4.7.0 adds a read-only mount of the server's CA bundle beside it, and pins the helper's `DOCKER_CONFIG` to `/root/.docker` so a build-time `HOME` or `DOCKER_CONFIG` variable cannot move it). Only the build-server path throws on a missing config; the ordinary path silently omits the mount. 4.4.0's Registries tab writes exactly this file (above).

**4.7.7 adds a fallback** (`dockerConfigPath()`): on a non-root server with no config for the SSH user, the helper mounts `/root/.docker/config.json` — where a `sudo docker login` lands — and the build-server path accepts it too. With neither file the mount is still omitted silently. On a root server the two are the same file. So from 4.7.7 the symptom below appears only when **neither** user has a login.

**What 4.3.19 actually changed** is commit `361d5a3c8 feat(deploy): pull compose images before stopping containers`. The image pull moved earlier in the deploy, which is what turns a pre-existing anonymous-pull condition into a visible, deploy-aborting failure. The log line `Pulling image-based services before stopping the current deployment` is absent at 4.3.14 and 4.3.18 and present at 4.3.19 — so its appearance in a deploy log dates the instance. Its absence no longer does: from 4.5.0 it is logged only when the compose file has registry-image services and no custom build command (§3, 4.5.0).

Symptom, unchanged and still the thing to recognise: a server where someone ran `sudo docker login ghcr.io` (credentials in root's home) while Coolify connects as `ubuntu` fails with `Error error from registry: unauthorized` on the first private image and `Interrupted` on the others. Because the pull now happens before anything stops, the running containers are untouched, the site stays up on the old images, and nothing looks wrong until you check what is deployed. The version jump arrives through Coolify's own auto-update, so it is easy to miss: check `docker inspect coolify --format '{{.Config.Image}} {{.Created}}'` on the control plane.

Fix: a login written to the SSH user's `~/.docker/config.json` — `docker login` as that user, or `sudo docker --config /home/<user>/.docker login` when that user is not in the `docker` group — owned by the user, mode 600; or copy root's config there. Then redeploy. Full detail and the diagnostic path in `07-github-actions-deployment.md` §2 and `08-troubleshooting.md` §2.4.

**Why it worked before** is an open question with a leading, unconfirmed explanation and a test that would settle it: §4 of `08-troubleshooting.md`.

**What is confirmed is that there are two credential contexts, and they differ.** Verified in source at 4.3.23 and unchanged at 4.4.6 and 4.5.0:

- The deploy's pre-pull runs **inside the helper**, which mounts the SSH user's `~/.docker/config.json` at `/root/.docker/config.json`, so it uses the **SSH user's** login (root's, from 4.7.7, when the SSH user has none on a non-root server). So does the deploy's `docker compose up` — **by default**. Two resource settings move that `up` onto the host: **Preserve repository during deployment**, and **raw compose deployment** without a custom start command (raw compose *with* a custom start command stays in the helper). The deploy log shows which ran: the helper form is prefixed `docker exec <helper>`, the host form is `sudo … docker compose --env-file /data/coolify/applications/<uuid>/.env --project-directory /data/coolify/applications/<uuid> … up -d`.
- Every host-side `docker compose up -d` — restart, start-after-stop, auto-start after a reboot, and the two deploy cases above — is sudo-wrapped whenever the server is non-root, so it reads **root's** `~/.docker/config.json`. (Service deploys and build-server pulls get the SSH user's from 4.5.1, `02-docker-compose.md` §8B.) Re-checked at 4.7.10: the preserve-repository and raw-compose `up` is still unprefixed.
- Build-server deploys run on the host too, and Coolify passes `up --pull always` explicitly, so they pull as root whatever the compose file says.

Observed consequence: with the login configured for the SSH user only, a private image pulls successfully during deploy and then fails `unauthorized` a few steps later, on the same image, as soon as something host-side is made to pull. `pull_policy: always` is what usually makes it pull — which is why that rule inverted at 4.3.19. With preserve-repository on, "a few steps later" is the same deploy: the pre-pull succeeds and the host-side `up -d` fails (observed on 4.3.23). See `02-docker-compose.md` §8B.

## 4. What Coolify actually is

### Control plane

One host runs the Coolify application itself, as a set of containers:

| Container | Role |
| --- | --- |
| `coolify` | The Laravel application and UI |
| `coolify-db` | Postgres; user and database are both `coolify` |
| `coolify-redis` | Queues and cache |
| `coolify-realtime` | WebSocket push for the UI — **gone since 4.4.0**, when realtime moved inside the `coolify` container (Laravel Reverb) |
| `coolify-proxy` | Traefik, if the control-plane host also runs workloads |

The control plane reaches every application server **over SSH** and drives Docker there. It does not require an agent.

### Application servers

Each server runs Docker plus a `coolify-proxy` container (Traefik by default, Caddy optionally). Coolify attaches the proxy to each resource's network at deploy time. Deployments run through a helper container, `ghcr.io/coollabsio/coolify-helper`, which clones the repository and executes the build.

### Resource hierarchy

```
Team
└── Project
    └── Environment          (production, staging, …)
        └── Resource         (Application | Database | Service)

Server
└── Destination              (a Docker network on that server)
```

A resource is deployed to a *destination* on a *server*. Environment variables can be shared at team, project and environment level — see `03-environment-variables.md`.

### Resource types

| Type | What it is |
| --- | --- |
| **Application** | Deployed from git or a registry image. Build packs: Nixpacks, Railpack, Static, Dockerfile, **Docker Compose**, Docker Image |
| **Database** | A Coolify-managed standalone Postgres / MySQL / MariaDB / MongoDB / Redis / KeyDB / Dragonfly / ClickHouse, with backups |
| **Service** | A one-click stack from Coolify's template catalogue |

For the applications this skill is about, the build pack is almost always **Docker Compose**. See `02-docker-compose.md`.

#### The auto-detect build packs: Nixpacks and Railpack

Verified as of August 2026:

- **Nixpacks is in maintenance mode.** Railway, its maker, states in the project README: "This project is currently in maintenance mode and is not under active development. We recommend using Railpack as a replacement." It still works, but it is not gaining new language/version support, and since **4.5.0** Coolify itself marks it deprecated in the UI and recommends Railpack.
- **Railpack** is Railway's successor (BuildKit-based, `railpack.json`, Mise instead of Nix). Coolify added it as a build pack in **v4.1.0 (18 May 2026)** and its docs still label it **Beta**; Railpack-related fixes continued landing through 4.2.0, so on older instances check the version (Rule 0) before assuming it exists.

When auto-detection fits the app at all — a single container, no workers, no sidecars, defaults acceptable — prefer **Railpack for new applications** and treat an existing Nixpacks app as migration-eligible rather than something to build on (config moves from `nixpacks.toml`/`NIXPACKS_*` to `railpack.json`/`RAILPACK_*`). The moment the app needs a second container, a queue worker, precise image control, or a CI-built image, graduate to Docker Compose and the rest of this skill applies.

For Railpack configuration itself — `railpack.json`, `RAILPACK_*` variables, plan inspection and debugging — do not recreate guidance here: use the official Railpack skill maintained in the `railwayapp/railpack` repo (`npx skills add railwayapp/railpack`), or its live docs index at <https://railpack.com/llms.txt>. This skill only covers the Coolify side of the seam (build-pack selection, variables entered as build-time variables in the Coolify UI, version availability).

## 5. Introspecting Coolify's own state

Coolify's Postgres is ground truth for what Coolify *thinks*, as opposed to what it renders. On the control plane:

```sh
# What columns actually exist on this version — do this before writing any query
docker exec coolify-db psql -U coolify -d coolify -t -A -c \
  "select column_name from information_schema.columns
   where table_name='applications' order by column_name;"

# Resource overview
docker exec coolify-db psql -U coolify -d coolify -t -A -F' | ' -c \
  "select uuid, name, coalesce(docker_compose_domains,'<NULL>'),
          length(coalesce(custom_labels,'')), coalesce(nullif(fqdn,''),'<EMPTY>')
   from applications order by name;"

# Which servers exist, and at which addresses
docker exec coolify-db psql -U coolify -d coolify -t -A -F' | ' -c \
  "select name, ip, \"user\", port from servers;"
```

Columns that matter on `applications` (verify they exist on your version): `fqdn`, `docker_compose_domains` (JSON, per-service domains), `custom_labels`, `docker_compose`, `docker_compose_raw`, `docker_compose_location`, `docker_compose_custom_build_command`, `docker_compose_custom_start_command`. Deploy output lands in `activity_log.properties`.

**`custom_labels` holds user-added labels only.** It is empty on most working applications. Its being empty means nothing.

## 6. Reaching the servers

In a typical cloud deployment the application servers admit SSH only from the control plane.

- The application server's **public** hostname is often unreachable even from the control plane, because that traffic hairpins out through the internet gateway and back. Jump to the **private/VPC address**.
- Coolify knows the right address: `select name, ip, "user", port from servers;`.
- No Coolify-managed key is needed if an ordinary developer key is authorised on both hosts:

  ```
  Host app-server
    HostName 10.0.x.y
    User ubuntu
    ProxyJump ubuntu@<control-plane-host>
  ```
- `docker` on the application server usually needs `sudo` for a non-root login.

## 7. Areas to re-verify on any version other than the one you tested

Treat these as version-bound and check rather than recall:

- Magic variable syntax and semantics (`SERVICE_FQDN_*`, `SERVICE_URL_*`, `SERVICE_PASSWORD*`), including which forms are recognised and what each emits.
- Where a domain is stored for a Compose resource — `applications.fqdn` vs `applications.docker_compose_domains` — and which one the UI writes. Note that `docker_compose_domains` keys changed in 4.3.0 from underscore-normalised names to the original compose service names, with dual-read for the old shape.
- The generated Traefik label set. (`loadbalancer.server.port` *is* emitted, whenever a port resolves — from the domain string on ≤ 4.3.14, from `domain_port_overrides` on 4.3.15+. It is absent only when no port is configured at all.)
- The `applications` table schema.
- Whether the Traefik API is exposed. On 4.1.x it is not (`--api.insecure=false`), so Traefik cannot be asked what it resolved.
- Pre/post-deployment commands and scheduled tasks — availability, and which container they target.
- Whether the compose file is re-read from git on every deploy or served from stored state.

The diagnostics in `08-troubleshooting.md` inspect Docker and Postgres directly rather than Coolify's UI, so they survive version changes better than anything describing Coolify's own behaviour.
