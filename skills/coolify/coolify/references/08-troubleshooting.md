# Troubleshooting Coolify Deployments

## 0. Method — read this before forming a theory

Every wrong answer in the episode this file is drawn from came from reasoning about *configuration*. Every correct one came from `docker inspect`, a SQL query, or a side-by-side comparison against a working resource.

1. **Check runtime state before theorising.**
2. **Diff against a known-good resource on the same host, early.** Two `docker inspect` outputs side by side beat every theory. This should be step one, not step ten.
3. **Write a falsifiable prediction per theory and check it before acting.** "If X caused this, then Y must be true." Several plausible theories die in one command.
4. **The UI's generated preview is not evidence.** "Show Deployable Compose" *renders* labels for display. It is the single most misleading artefact available, and it looks authoritative.
5. **Bad tests are worse than no tests.** Grepping Coolify's stored compose for a string that only appears in a *comment* produces a confident false negative — Coolify strips comments when it re-serialises.
6. **Distinguish "I fixed it" from "it started working."** Changes shipped alongside a recovery are not thereby proven.
7. **Establish the version first** (`01-architecture-and-versions.md` §2). A column name recalled from an older schema failed outright; the same risk applies to every remembered behaviour.

## 1. Symptom → check → cause

| Symptom | One-command check | Most likely cause |
| --- | --- | --- |
| `503 no available server` | Count `traefik.*` labels on the container (§2.1) | **0 labels → the resource has no domain set.** No domain, no router |
| `503`, but 11+ labels present | Count the image's exposed ports (§2.2) | More than one exposed port and no `loadbalancer.server.port` → Traefik routes to the **lowest-numbered** one, which may be the wrong one (§2.2) |
| `404` on HTTP, `503` on HTTPS | As above | A router exists for HTTPS only; same problem |
| `502 Bad Gateway`, labels present | Exposed ports (§2.2) against the port the app listens on | No `loadbalancer.server.port`, and the app does not listen on the **lowest** exposed port — FrankenPHP exposes `80 443 2019`, an app on 8080 gets 502. Set the domain's port (`02-docker-compose.md` §4) |
| Container crash-loops: `exec /usr/local/bin/<entrypoint>: exec format error` | `uname -m` on the server vs `docker image inspect <image> --format '{{.Architecture}}'` | The image was built for another CPU architecture — an `amd64` build on an `aarch64` server. Not a broken script. `07-github-actions-deployment.md` §5 |
| Deploy reports the container unhealthy, but `docker inspect` says healthy | `docker inspect coolify --format '{{.Config.Image}}'` on the control plane | **Running 4.3.22.** Saved command output is untrimmed, so `"healthy"\n` matches neither branch of the health-check loop. Upgrade to 4.3.23 |
| Compose service routes to the wrong port after upgrading | Read the service's own `ports:`/exposed ports, then `domain_port_overrides` | 4.3.16/4.3.18 made Compose labels use **each service's** ports with the application port only as a fallback; a service domain with no explicit port no longer inherits the application's |
| Saving a domain fails: "hostname must be a fully qualified domain name" | Look for a host with no dot | Since 4.3.13 a single-label hostname is rejected for application, service and preview domains, in the UI and the API, unless it parses as an IP. Stored domains are not invalidated retroactively, so this appears the next time that resource's domains are edited |
| Intermittent HTTPS failures, works on retry | `grep -n 'networks:' docker-compose.yml` | A custom `networks:` block puts containers on two networks; Traefik picks non-deterministically |
| TLS presents `CN=TRAEFIK DEFAULT CERT` | `openssl s_client -connect host:443 -servername host` | Traefik was asked for that SNI and has no certificate. Usually a consequence of having no working router, not a separate ACME fault |
| Deploy fails: `image "…": already exists` | Count services carrying `build:` | Two or more building into one `image:` tag; buildx bake races on export |
| Deploy fails right after a successful build: `pull access denied for <image>` | Does a service without `build:` use the `image:` of one that has it, or does a custom build command produce the image? Coolify version | **4.3.19–4.4.7.** The pre-pull treats a reused or custom-built tag as a registry image. With a registry-qualified tag it can instead pull the *older* registry copy over the new build, silently. Fixed in 4.5.0 (`01-architecture-and-versions.md` §3) |
| Deploy rejected: `Service "…" sets deploy.replicas to N` (or `scale`) | The service's `scale` / `deploy.replicas` | 4.5.0+ refuses values above 1, because Coolify's fixed `container_name` never allowed them. Split into separate services (`02-docker-compose.md` §3) |
| Deploy fails pulling an image | On 4.4.0+, the server's Registries tab → check (or `POST /servers/{uuid}/registries/{registry}/check`). Otherwise `docker pull <image>` **on the server, as the SSH user, no `sudo`** — or `sudo docker --config /home/<user>/.docker pull <image>` when that user is not in the `docker` group | No `docker login` for the registry, or logged in as a different user than Coolify connects as. **Pre-pull succeeded and `up -d` failed `unauthorized` in the same deploy, with the `up` logged as `sudo … docker compose … --project-directory /data/coolify/applications/<uuid> … up -d` rather than `docker exec <helper> …`: the resource preserves its repository or uses raw compose deployment, so the `up` ran as root, and `pull_policy: always` made it pull. Drop the line (`02-docker-compose.md` §8B).** **If it worked yesterday and Coolify upgraded overnight: the helper has always mounted the SSH user's `~/.docker/config.json`, or nothing if it is missing (root's, from 4.7.7, on a non-root server); 4.3.19 moved the image pull ahead of the container stop, which is what makes a root-only login start failing visibly.** Log signature: one image `unauthorized`, the rest `Interrupted`, no new containers on the server. `07-github-actions-deployment.md` §2 |
| Container healthy, site still 503 | `docker network inspect <resource-uuid>` | Rules network *out*: the proxy should be listed alongside your services and able to reach them directly. On 4.4.0+ a missing attachment no longer heals itself hourly — redeploy the resource or restart the proxy |
| Deploys have downtime they did not have before 4.4.0 | `is_consistent_container_name_enabled` and `custom_internal_name` on `application_settings` | The 4.4.0 migration switched consistent naming on for every application with a stored custom name, and consistent naming has no rolling update. Clear the custom name; use `custom_container_name_prefix` for readable names — but not on a resource that runs scheduled tasks (row below; `01-architecture-and-versions.md` §3) |
| Coolify itself will not start after an upgrade: `s6-overlay … Permission denied` | `docker inspect coolify --format '{{.Config.Image}}'` | **4.4.4 or 4.4.5.** Upgrade to 4.4.7 or later — 4.4.6 fixed the startup failure but predates the 21 Oct 2026 security release |
| Deploy succeeds, code unchanged | `docker inspect <container> --format '{{.Image}}'` then compare to the registry digest; check the Coolify version | On ≤ 4.3.18, a missing `pull_policy: always` reuses the stale local `latest`. On 4.3.19+ Coolify pre-pulls — **except on 4.5.0+ when the resource has a custom build command**, which skips the pre-pull. Otherwise look elsewhere, and do not add the line (`02-docker-compose.md` §8B) |
| CI green, nothing deployed | The deploy step's HTTP method | `GET` on `/deploy` returns `405` since 4.2.0 |
| Container flapping / marked unhealthy | `docker inspect <c> --format '{{json .State.Health}}' \| jq` | A health check rejecting a legitimate 302/401/403, or a worker inheriting the web image's `HEALTHCHECK` |
| A variable changed in the UI has no effect | Whether the framework caches configuration | Compiled config cache from an earlier build (`config:cache`, compiled container) |
| A value in the container has extra backslashes or quotes the UI does not show | The variable's page for an **Old escaping** warning (4.5.0+); `docker exec <c> printenv <VAR>` | The variable predates 4.5.0 and keeps legacy escaping; re-saving does not convert it. On a Compose resource on 4.5.x it worked until the upgrade, because up to 4.4.7 Coolify inlined the unescaped value into the compose file; upgrade to 4.6.0+. Otherwise delete and re-add it, restart, and update the database too if it is a password (`03-environment-variables.md` §5) |
| Drupal returns 400 `The provided host name is not valid for this server` on every request after a Coolify upgrade, repository unchanged | `docker exec <c> printenv TRUSTED_HOST_PATTERNS` — doubled backslashes (`^example\\.com$`)? | Upgrade from 4.4.x to 4.5.x; the variable is on legacy escaping (row above). Upgrade to 4.6.0+, or delete and re-add it with Literal on, then redeploy (`06-drupal.md` §3) |
| Deploy fails at once: `The application <name> also builds the Docker image <image>` | **Docker image name** in both applications' General settings | Since 4.6.0 two applications in a team that build and push cannot share a Docker image name. Give each its own (`01-architecture-and-versions.md` §3, 4.6.0) |
| API delete returns `403` for a token that can write | The token's abilities | Since 4.6.0 deletes need `delete` (or `root`). Tokens that had `write` before the upgrade were given it; new tokens need it ticked |
| Compose build fails: `required variable <VAR> is missing a value` for a runtime-only variable | Coolify version; is the variable `${VAR:?}` and not marked build-time? | 4.5.0–4.5.2 did not pass runtime-only values to the build's interpolation ([#12363](https://github.com/coollabsio/coolify/issues/12363)). Upgrade to 4.5.3 |
| Scheduled task fails: `No valid container was found. Is the container name correct?` | `custom_container_name_prefix` on `application_settings`; how many containers the resource runs | A container-name prefix (4.4.0+) on a resource with more than one container: the task runner looks for `<service>-<resource-uuid>`. Clear the prefix and redeploy (`01-architecture-and-versions.md` §3, 4.5.0). Read in source, not yet observed |
| Every command to a server fails: `The SSH host key of this server changed, so Coolify did not connect` | The server's **Security** page; was the server rebuilt or its IP reused? | 4.7.0+ pins each server's SSH host key on first connection. In the default `warn` mode a changed key only notifies; under `enforce` (`SSH_HOST_KEY_CHECKING=enforce`, or per server) Coolify refuses to connect until an admin trusts the new key. A rebuilt server is the usual cause — confirm the new key out of band before trusting it |
| SSH private key from a variable rejected: `error in libcrypto` | Does the value end in a newline? | Up to 4.6.0 Coolify trimmed the trailing newline of multiline values. On 4.7.0+ save the variable again (`03-environment-variables.md` §5) |
| Scheduled task stopped running, no new failures | The task's page: disabled, with a reason? Is the resource running? | 4.7.0+ disables a task after ten failures in a row spanning over 24 hours, and silently skips runs while the resource has no running container (`05-php-applications.md`, Scheduler) |
| Fresh install: the `Register` page will not create the first account, even right after a restart | Coolify version | 4.7.0–4.7.1 closed the root setup window as soon as Coolify started. Upgrade to 4.7.2+ (or reinstall with it), then register within ten minutes of start (`01-architecture-and-versions.md` §3, 4.7.2–4.7.5) |
| A preview deployment is missing a variable that production has | The preview deployment log: `These production variables have no preview variable` (4.7.4+); Coolify version; is **Public PR deployments** on? | 4.5.1–4.7.3 gave previews only their own preview variables. 4.7.4+ passes production runtime variables without a preview copy, but only when the application has at least one runtime preview variable and public PR deployments are off. Otherwise add the variable under Environment Variables → Preview Deployments |
| Data gone after upgrading to 4.7.7; the container mounts an empty folder | The volume entry in the compose file: a variable in the host path (`${DATA}/config:/config`)? `docker volume ls \| grep <resource-uuid>` | 4.7.7 resolved the variable to a host path where earlier versions made a named volume. The data is still in the named volume. Upgrade to 4.7.8+, which mounts it again while its Persistent Storage entry exists (`02-docker-compose.md` §6) |
| A Compose service can no longer reach another stack or a shared database after upgrading to 4.7.9 | Which services list the shared network under their own `networks:` | 4.7.9 joins each service only to the networks it declares; before, every service joined every top-level network. Declare it on the service, or use **Connect to Predefined Network** (`04-shared-infrastructure.md` §3) |
| A variable has a stray space the app chokes on (a token, a hostname) | The `Value` field's edge-space warning; `docker exec <c> printenv <VAR> \| od -c \| tail -2` | From 4.7.7 single-line values keep leading and trailing spaces; earlier versions trimmed them. Remove the space, or quote the value in the developer view if it is meant |
| A value from a repository `env_file` is not in the container, or the deploy log warns an env file was skipped | Coolify version; is the file committed? Its path relative to the **compose file's** directory; a Coolify variable with the same name? | Up to 4.7.6 Coolify dropped your `env_file` entries at deploy. 4.7.7+ loads them before Coolify's `.env`, so a Coolify variable with the same key wins, and skips a file that is not in the repository |
| Compose build cannot find files, `build.context` looks right | Base directory vs the compose file's directory | Relative paths resolve from the **base directory**, not the compose file's folder (`02-docker-compose.md` §2) |
| A variable removed from git still appears | Coolify's variable list for the resource | Coolify's store persists independently of the compose file |
| Everything looks right in the UI | **Stop trusting the UI** | The deployable-compose preview generates labels for display, not for deployment |

## 2. Diagnostic toolkit

### 2.1 Does the container have Traefik labels at all?

The single most useful command. A working resource showed **11** Traefik labels; the broken one showed **0** (of 31 total, the rest being Compose's own and `coolify.*`).

```sh
docker inspect <container> --format '{{range $k,$v := .Config.Labels}}{{$k}}
{{end}}' | grep -c traefik
```

Then read them:

```sh
docker inspect <container> --format '{{range $k,$v := .Config.Labels}}{{$k}}={{$v}}
{{end}}' | grep traefik | sort
```

Note: a Coolify app with no port configured has **no** `traefik.http.services.*.loadbalancer.server.port` label, so its absence proves nothing on its own.

On **4.3.15+** the inference in the other direction broke too: the port is no longer read from the domain string but from `domain_port_overrides`, so a portless domain does **not** mean no port is set. Check the column:

```sh
docker exec coolify-db psql -U coolify -d coolify -t -A -F' | ' -c \
 "select name, coalesce(nullif(fqdn,''),'<EMPTY>'),
         coalesce(domain_port_overrides::text,'<NULL>')
  from applications order by name;"
```

### 2.2 How many ports does the image expose?

```sh
docker inspect <image-or-container> \
  --format '{{range $p,$v := .Config.ExposedPorts}}{{$p}} {{end}}'
```

Typical Coolify apps expose exactly one. Some PHP base images expose four — `80/tcp 443/tcp 443/udp 2019/tcp`, the last being Caddy's admin API. `expose:` in the compose file cannot *reduce* this and is inert when the image already declares the port.

**Traefik is not confused by multiple ports — it picks the lowest.** An explicit `loadbalancer.server.port` wins; otherwise the exposed ports are sorted numerically and the lowest is used (Traefik v3.7). It is deterministic, and it neither errors nor picks at random.

So the four-port PHP image resolves to **80**, which is the correct port — which is why those apps work. The real failure mode is not "cannot infer" but "infers the lowest, and the lowest is wrong" — an image exposing, say, `2019` and `8080` would route to the admin API. Traefik's docs say you *must* specify a port for multi-port containers; that is advice, not enforcement.

(Note the field: Traefik reads `NetworkSettings.Ports`; the command above reads `Config.ExposedPorts`. They usually agree, but check both if a result surprises you.)

### 2.3 Compare against a known-good resource on the same host

**The highest-value move available, and it is routinely made far too late.**

```sh
for c in <broken-container> <working-container>; do
  echo "## $c"
  docker inspect "$c" --format '{{range $k,$v := .Config.Labels}}{{$k}}={{$v}}
{{end}}' | grep -i traefik | sort
  echo "   ports: $(docker inspect "$c" --format '{{range $p,$v := .Config.ExposedPorts}}{{$p}} {{end}}')"
  echo "   nets:  $(docker inspect "$c" --format '{{range $n,$v := .NetworkSettings.Networks}}{{$n}} {{end}}')"
done
```

Two containers side by side answer in seconds what hours of theorising will not.

### 2.4 Query Coolify's database

Ground truth for what Coolify *thinks*, as opposed to what it renders. On the control plane:

```sh
docker exec coolify-db psql -U coolify -d coolify -t -A -F' | ' -c \
 "select uuid, name, coalesce(docker_compose_domains,'<NULL>'),
         length(coalesce(custom_labels,'')), coalesce(nullif(fqdn,''),'<EMPTY>')
  from applications order by name;"
```

For a Compose resource the per-service domain lives in `docker_compose_domains`, e.g. `{"web":{"domain":"https://host"}}`. Deploy output is in `activity_log.properties`.

**Deployment logs without the UI** (verified on 4.3.19): each deploy is a row in `application_deployment_queues`, and its full log is the `logs` column, a JSON array of `{"output": …, "type": "stdout"|"stderr", …}` entries. The `deployment_uuid` is the one the `/deploy` webhook response returns to CI, so a failed pipeline can be traced end to end from the Actions log:

```sh
docker exec coolify-db psql -U coolify -d coolify -t -A -c  "select deployment_uuid, status, created_at from application_deployment_queues order by id desc limit 5;"
docker exec coolify-db psql -U coolify -d coolify -t -A -c  "select logs from application_deployment_queues where deployment_uuid='<uuid>';"  | python3 -c 'import sys,json; [print(e.get("output","")) for e in json.load(sys.stdin)]'
```

Read it bottom-up: the `Deployment failed: Command execution failed` block names the command; the lines just above it are the real error. A pull failure sits under `Pulling image-based services before stopping the current deployment` — which also tells you the old containers were never touched, so the site is still up on the previous images.

**Verify the column names against your version before writing any query** (`01-architecture-and-versions.md` §5). And note that `custom_labels` holds **user-added** labels only — it is empty on most working applications, so its being empty means nothing.

### 2.5 Traefik's own view

```sh
docker inspect coolify-proxy --format '{{range .Args}}{{println .}}{{end}}'
docker logs --since 15m coolify-proxy 2>&1 | grep -iE "error|port is missing|no valid"
docker exec coolify-proxy sh -c \
  'wget -q -S -O /dev/null --header="Host: <host>" http://<container-ip>:80/'
```

Coolify runs Traefik with `--providers.docker --providers.docker.exposedbydefault=false` and, on 4.1.x at least, `--api.insecure=false` — so **the API is not reachable and Traefik cannot be asked what it resolved.** That is a real limit on how far this can be diagnosed from the host.

Coolify may also write file-provider configuration; check `/data/coolify/proxy/dynamic/` for stale routers.

### 2.6 Container health

```sh
docker inspect <container> --format '{{json .State.Health}}' | jq
docker inspect <container> --format '{{.Config.Healthcheck.Test}}'
docker logs --tail 100 <container>
```

The recorded `Output` of the last few probes usually names the problem outright — a 302 to an installer, a 400 from a trusted-host check, a connection refused during a slow boot that needs a longer `start_period`.

### 2.7 Connectivity from inside the container

Always test from inside; testing from the host proves nothing about the container's network.

```sh
docker exec <container> sh -c 'getent hosts <db-host>'
docker exec <container> sh -c 'nc -zv <db-host> <db-port>'
docker exec <container> env | sort            # what the app actually received
```

## 3. Worked example — five confident theories, all wrong

One `503 no available server`. Five explanations were produced and acted on before the real cause — an **empty domain field** on the resource — was spotted by the operator, not by any of the reasoning.

| Theory | Killed by |
| --- | --- |
| The health check rejected the empty-database 302, so the container was unhealthy and Traefik dropped it | The container reported **healthy** throughout the 503 |
| `SERVICE_FQDN_<SVC>_<PORT>` suppressed the `loadbalancer.server.port` label, and Traefik cannot infer a port from four | No port label is generated **either way**, and a working app on the host has none either. (Observed on 4.1.x. From 4.3.15 the label *is* generated whenever a port resolves, including from `domain_port_overrides` — so re-run this check rather than reusing the conclusion.) The premise was also wrong: Traefik infers deterministically from four ports, taking the lowest — §2.2. |
| `coolify-proxy` was not attached to the resource's network | It was, and it could reach the container on `:80` directly — it got the app's 401 |
| `applications.custom_labels` was empty in Coolify's database | **Nine of ten** applications on that host had it empty and worked; it holds user-added labels only |
| `docker_compose_raw` was stale relative to git | Bad test — it was grepped for a string appearing only in a **comment**, and Coolify strips comments |

Two of these had a *true premise* and a false conclusion. The four exposed ports were real; Traefik's single-port inference rule is real. **Being right about the mechanism is not being right about the cause.**

The one command that would have ended it in seconds is §2.1 — count the Traefik labels. Zero labels means no router, which means no domain.

## 4. Open questions

Recorded so they are not silently re-derived as facts:

- **Why can a domain empty itself?** Observed once on a resource where it had previously been set and working. The only plausible link was that `SERVICE_FQDN_<SVC>_<PORT>` had just been removed from the compose file. Testable: remove it from a working resource, redeploy several times, see whether the domain survives. **Bounded to ≤ 4.3.16** — 4.3.17 changed the regeneration guard, so any retest must run on current and the old result cannot be carried forward.
- **What authenticated private registry pulls before 4.3.19?** Narrowed, not closed. 4.3.19 did not only move the pull — it introduced `docker compose ... pull --ignore-buildable`, which pulls unconditionally, where previously the only pull was whatever `docker compose up -d` did, and `up` pulls only when the image is missing locally and tolerates a failed pull when a usable local image exists. The leading explanation is therefore that the anonymous pull was **already failing before 4.3.19, silently**, with the server continuing to run a stale local image. Confirming it: on a server with no `~/.docker/config.json` for the SSH user and the private image already present, run both forms by hand and compare exit codes. See `01-architecture-and-versions.md` §3.
- ~~**Does Coolify fail a deploy on an unhealthy container?**~~ **Answered by observation: no.** A deployment was reported as passed while the application itself was failing — an unhealthy container does not gate the deploy. Treat a green deployment as "the containers started", never as "the application works", and check health separately (§2.6).
- **Do post-deployment commands and scheduled tasks behave as documented, and what happens on failure?** Untested.
