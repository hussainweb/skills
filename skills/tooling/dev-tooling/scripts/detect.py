#!/usr/bin/env python3
"""Print the facts dev-tooling needs about a project, as "key: value" lines.

Facts only: layers, packages and their package managers, catalog tools found in
manifests, lock files and installs (with versions), existing configs, how tools
are already orchestrated, gitignore rules that affect config file names, and
machine binaries. Installs nothing and changes nothing.

Usage: python3 detect.py [project-dir]
"""
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

try:
    import tomllib
except ImportError:  # Python < 3.11
    tomllib = None

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
PRUNE = {"node_modules", "vendor", ".git", "dist", "build", ".ddev", ".serena", ".dart_tool", ".fvm", "target"}

# Catalog packages whose presence and version matter.
JS_TOOLS = ["typescript", "@typescript/native-preview", "oxlint", "oxlint-tsgolint", "oxfmt",
            "eslint", "prettier", "@biomejs/biome", "fallow", "jscpd", "stylelint",
            "@projectwallace/stylelint-plugin", "typescript-eslint", "gulp-typescript",
            "@playwright/test", "storybook", "@storybook/addon-mcp", "@spotlightjs/spotlight",
            "vite-plus"]
JS_FRAMEWORKS = ["vue", "svelte", "astro", "@angular/core", "next", "react"]
PHP_TOOLS = ["drupal/core", "drupal/core-recommended", "drupal/core-dev", "drupal/coder",
             "phpstan/phpstan", "mglaman/phpstan-drupal", "phpstan/extension-installer",
             "larastan/larastan", "laravel/pint", "laravel/boost", "laravel/framework",
             "rector/rector", "squizlabs/php_codesniffer", "vincentlanglet/twig-cs-fixer",
             "friendsoftwig/twigcs", "phpro/grumphp", "phpro/grumphp-shim",
             "drupal/ai_best_practices"]
DART_TOOLS = ["very_good_analysis", "flutter_lints", "lints", "build_runner", "riverpod_lint",
              "custom_lint", "flutter_riverpod", "riverpod", "hooks_riverpod", "go_router",
              "mocktail", "mockito", "freezed", "json_serializable", "import_rules", "dcm"]
# Rust crates worth naming: web frameworks and the data layer, for the documentation index.
RUST_FRAMEWORKS = ["laravel-rust", "loco-rs", "axum", "actix-web", "rocket", "leptos", "tauri",
                   "tonic", "tokio", "sqlx", "diesel", "sea-orm"]
CARGO_SUBCOMMANDS = r"fmt|clippy|check|build|test|nextest|deny|audit|shear|machete|udeps|doc|llvm-cov|semver-checks|miri|vet"


def out(key, value):
    if value not in (None, "", []):
        print(f"{key}: {value}")


def run(*cmd, cwd=ROOT, timeout=10):
    try:
        r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
        return r.returncode, r.stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return 1, ""


def file_list():
    code, text = run("git", "ls-files", "--cached", "--others", "--exclude-standard")
    if code == 0:
        return [f for f in text.splitlines() if f and (ROOT / f).exists()]
    files = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in PRUNE]
        rel = Path(dirpath).relative_to(ROOT)
        files += [str(rel / f) if str(rel) != "." else f for f in filenames]
    return files


def load_json(path):
    try:
        raw = Path(path).read_text()
        try:
            return json.loads(raw)
        except ValueError:
            cleaned = re.sub(r",(\s*[}\]])", r"\1", re.sub(r"(?m)^\s*//.*$", "", raw))
            return json.loads(cleaned)
    except (OSError, ValueError):
        return {}


FILES = file_list()
IN_GIT = run("git", "rev-parse", "--is-inside-work-tree")[0] == 0


def load_toml(path):
    if tomllib is None:
        return {}
    try:
        return tomllib.loads(Path(path).read_text(errors="replace"))
    except (OSError, ValueError):
        return {}


def matching(pattern, limit=None):
    rx = re.compile(pattern)
    hits = [f for f in FILES if rx.search(f) and not re.search(r"(^|/)(node_modules|vendor)/", f)]
    return hits[:limit] if limit else hits


layers = ["universal"]
print(f"root: {ROOT}")

# --- Drupal webroot (needed to flag scaffolded files) ---------------------------
composer = load_json(ROOT / "composer.json")
webroot = None
if composer:
    loc = composer.get("extra", {}).get("drupal-scaffold", {}).get("locations", {}).get("web-root")
    if loc:
        webroot = loc.strip("/").removeprefix("./") or "."
    else:
        for d in ("web", "docroot", "html"):
            if (ROOT / d / "core").is_dir() or (ROOT / d / "index.php").exists():
                webroot = d
                break

# --- JavaScript / TypeScript, per manifest directory ------------------------------
root_pkg = load_json(ROOT / "package.json")
workspace_root = (ROOT / "pnpm-workspace.yaml").exists() or "workspaces" in root_pkg


def pm_for(d):
    p = ROOT / d
    for lock, pm in (("pnpm-lock.yaml", "pnpm"), ("yarn.lock", "yarn"), ("bun.lock", "bun"),
                     ("bun.lockb", "bun"), ("package-lock.json", "npm")):
        if (p / lock).exists():
            return pm
    pkg = load_json(p / "package.json")
    if str(pkg.get("packageManager", "")).startswith("pnpm"):
        return "pnpm"
    if d != "." and workspace_root:
        return "workspace member of ."
    return "npm (no lockfile)"


def installed_version(d, name):
    v = load_json(ROOT / d / "node_modules" / name / "package.json").get("version")
    if not v and (ROOT / "node_modules" / name).exists():
        v = load_json(ROOT / "node_modules" / name / "package.json").get("version")
    return v


manifests = sorted(matching(r"(^|/)package\.json$", 25), key=lambda m: (m != "package.json", m))
ts_any = False
for m in manifests:
    d = str(Path(m).parent)
    pkg = load_json(ROOT / m)
    deps = {**pkg.get("dependencies", {}), **pkg.get("devDependencies", {})}
    has_nm = (ROOT / d / "node_modules").is_dir() or (d != "." and workspace_root and (ROOT / "node_modules").is_dir())
    ts_files = len([f for f in FILES if f.startswith("" if d == "." else d + "/") and re.search(r"\.(ts|tsx|mts|cts)$", f) and not f.endswith(".d.ts")])
    tsconfig = (ROOT / d / "tsconfig.json").exists()
    if "typescript" in deps or tsconfig:
        ts_any = True
    out(f"js[{d}]", f"pm={pm_for(d)} node_modules={'yes' if has_nm else 'no'} ts_files={ts_files} tsconfig={'yes' if tsconfig else 'no'}")
    fws = []
    for f in JS_FRAMEWORKS:
        if f in deps:
            iv = installed_version(d, f) if has_nm else None
            fws.append(f"{f}@{deps[f]}" + (f" (installed {iv})" if iv else ""))
    out(f"js[{d}].frameworks", ", ".join(fws))
    tools = []
    for t in JS_TOOLS:
        if t in deps:
            iv = installed_version(d, t) if has_nm else None
            tools.append(f"{t}@{deps[t]}" + (f" (installed {iv})" if iv else ""))
    sentry = sorted(k for k in deps if k.startswith("@sentry/"))
    if sentry:
        tools.append("sentry: " + " ".join(sentry))
    out(f"js[{d}].tools", ", ".join(tools))
    scripts = pkg.get("scripts", {})
    out(f"js[{d}].scripts", ", ".join(f"{k}=\"{v}\"" for k, v in scripts.items() if re.search(r"lint|format|check|dupes|health|test|build", k))[:600])
if manifests:
    layers.append("javascript")
    if ts_any:
        layers.append("typescript")

# --- CSS -------------------------------------------------------------------------
css = matching(r"\.(css|scss|sass|less|pcss)$")
if css:
    layers.append("css")
    groups = {}
    for f in css:
        # Group by nearest directory that has a package.json, else by first three path parts.
        p = Path(f).parent
        owner = None
        while True:
            if (ROOT / p / "package.json").exists():
                owner = str(p)
                break
            if str(p) in (".", ""):
                break
            p = p.parent
        key = owner if owner is not None else "/".join(f.split("/")[:3]) + " (no package.json)"
        groups[key] = groups.get(key, 0) + 1
    out("css.files", len(css))
    for k, v in sorted(groups.items(), key=lambda kv: -kv[1])[:8]:
        out(f"css.owner[{k}]", v)

# --- PHP and frameworks ---------------------------------------------------------------
if composer:
    layers.append("php")
    req = composer.get("require", {})
    req_dev = composer.get("require-dev", {})
    lock = load_json(ROOT / "composer.lock")
    locked = {p["name"]: p.get("version") for p in lock.get("packages", []) + lock.get("packages-dev", [])}
    out("php.constraint", req.get("php"))
    out("php.vendor_installed", "yes" if (ROOT / "vendor").is_dir() else "no")
    rows = []
    for t in PHP_TOOLS:
        where = "require" if t in req else "require-dev" if t in req_dev else "transitive" if t in locked else None
        if where:
            rows.append(f"{t} [{where}" + (f" {locked[t]}" if t in locked else "") + "]")
    out("php.tools", ", ".join(rows))
    plugins = composer.get("config", {}).get("allow-plugins", {})
    if isinstance(plugins, dict):
        out("php.allow_plugins", ", ".join(k for k, v in plugins.items() if v))
    out("php.scripts", ", ".join(composer.get("scripts", {}).keys()))
    is_drupal = any(k in req for k in ("drupal/core", "drupal/core-recommended")) or (webroot and (ROOT / webroot / "core").is_dir())
    if is_drupal:
        layers.append("drupal")
        out("drupal.webroot", webroot or "unknown")
        out("drupal.core", locked.get("drupal/core") or req.get("drupal/core-recommended") or req.get("drupal/core"))
        sync = matching(r"(^|/)core\.extension\.yml$", 1)
        out("drupal.config_sync", str(Path(sync[0]).parent) if sync else None)
    if (ROOT / "artisan").exists() and "laravel/framework" in req:
        layers.append("laravel")
        out("laravel.framework", locked.get("laravel/framework") or req.get("laravel/framework"))

# --- Python -------------------------------------------------------------------------------
if matching(r"(^|/)(pyproject\.toml|requirements[^/]*\.txt|setup\.py|uv\.lock)$"):
    layers.append("python")
    pm = "uv" if (ROOT / "uv.lock").exists() else "poetry" if (ROOT / "poetry.lock").exists() else "none-detected"
    out("python.package_manager", pm)
    py = (ROOT / "pyproject.toml").read_text() if (ROOT / "pyproject.toml").exists() else ""
    tools = [t for t in ("ruff", "ty", "mypy", "pyright", "black", "isort", "flake8", "pylint") if re.search(rf"(^|[\s\"'\[]){t}\b", py)]
    out("python.tools_mentioned", ", ".join(tools))
    out("python.requires", (re.search(r'requires-python\s*=\s*"([^"]+)"', py) or [None, None])[1])

# --- Go, per module ------------------------------------------------------------------
gomods = sorted(matching(r"(^|/)go\.mod$", 10), key=lambda m: (m != "go.mod", m))
if gomods or (ROOT / "go.work").exists():
    layers.append("go")
    out("go.work", "yes" if (ROOT / "go.work").exists() else None)
    for m in gomods:
        d = str(Path(m).parent)
        text = (ROOT / m).read_text(errors="replace")
        ver = re.search(r"^go\s+(\S+)", text, re.M)
        tc = re.search(r"^toolchain\s+(\S+)", text, re.M)
        out(f"go[{d}]", f"go={ver.group(1) if ver else '?'}" + (f" toolchain={tc.group(1)}" if tc else ""))
        tools = re.findall(r"^tool\s+([^\s(]\S*)", text, re.M)
        block = re.search(r"^tool\s*\((.*?)^\)", text, re.M | re.S)
        if block:
            tools += re.findall(r"^\s*(\S+)", block.group(1), re.M)
        out(f"go[{d}].tools", ", ".join(tools))
    out("go.templ_files", len(matching(r"\.templ$")))
    out("go.tools_go", ", ".join(matching(r"(^|/)tools\.go$", 4)))

# --- Dart / Flutter, per pubspec -----------------------------------------------------
pubspecs = sorted(matching(r"(^|/)pubspec\.yaml$", 10), key=lambda m: (m != "pubspec.yaml", m))
if pubspecs:
    layers.append("dart")
    for m in pubspecs:
        d = str(Path(m).parent)
        p = ROOT / d
        text = (ROOT / m).read_text(errors="replace")
        env_block = re.search(r"^environment:\s*$(.*?)(?=^[a-zA-Z0-9_-]+:|\Z)", text, re.M | re.S)
        sdk = re.search(r"^\s+sdk:\s*['\"]?([^'\"#\n]+)", env_block.group(1), re.M) if env_block else None
        fl_ver = re.search(r"^\s+flutter:\s*['\"]?([^'\"#\n]+)", env_block.group(1), re.M) if env_block else None
        deps_block = re.search(r"^dependencies:\s*$(.*?)(?=^[a-zA-Z0-9_-]+:|\Z)", text, re.M | re.S)
        dev_block = re.search(r"^dev_dependencies:\s*$(.*?)(?=^[a-zA-Z0-9_-]+:|\Z)", text, re.M | re.S)
        deps_text = deps_block.group(1) if deps_block else ""
        dev_text = dev_block.group(1) if dev_block else ""
        is_flutter = bool(re.search(r"^\s+sdk:\s*flutter\b", deps_text, re.M) or re.search(r"^flutter:\s*$", text, re.M))
        has_lock = (p / "pubspec.lock").exists()
        has_pkg_cfg = (p / ".dart_tool" / "package_config.json").exists()
        parts = [f"flutter={'yes' if is_flutter else 'no'}"]
        if sdk:
            parts.append(f"sdk={sdk.group(1).strip()}")
        if fl_ver:
            parts.append(f"flutter_sdk={fl_ver.group(1).strip()}")
        parts.append(f"lock={'yes' if has_lock else 'no'}")
        parts.append(f"installed={'yes' if has_pkg_cfg else 'no'}")
        out(f"dart[{d}]", " ".join(parts))
        locked = {}
        if has_lock:
            lock_text = (p / "pubspec.lock").read_text(errors="replace")
            for lm in re.finditer(r"^  ([a-zA-Z0-9_]+):\s*\n((?:    .*\n)*)", lock_text, re.M):
                lv = re.search(r'^\s+version:\s*"([^"]+)"', lm.group(2), re.M)
                if lv:
                    locked[lm.group(1)] = lv.group(1)
        rows = []
        for t in DART_TOOLS:
            in_deps = bool(re.search(rf"^  {re.escape(t)}:", deps_text, re.M))
            in_dev = bool(re.search(rf"^  {re.escape(t)}:", dev_text, re.M))
            where = "dependencies" if in_deps else "dev_dependencies" if in_dev else None
            if where:
                rows.append(f"{t} [{where}" + (f" {locked[t]}" if t in locked else "") + "]")
        out(f"dart[{d}].tools", ", ".join(rows))

# --- Rust, per Cargo.toml ----------------------------------------------------------------
# Read from the manifests with tomllib. Never `cargo metadata`: it needs the toolchain and
# the network, and the toolchain may live only in a container.
cargo_manifests = sorted((m for m in matching(r"(^|/)Cargo\.toml$") if not re.search(r"(^|/)target/", m)),
                         key=lambda m: (m != "Cargo.toml", m))[:40]
if cargo_manifests:
    layers.append("rust")
    if tomllib is None:
        out("rust.note", "python older than 3.11 has no tomllib; Cargo.toml files were found but not parsed")
    crates = {str(Path(m).parent): load_toml(ROOT / m) for m in cargo_manifests}
    # An empty `[workspace]` table only detaches a package from a workspace above it.
    ws_roots = {d: c["workspace"] for d, c in crates.items() if isinstance(c.get("workspace"), dict) and c["workspace"]}

    def ws_members(d):
        base = ROOT / d
        found = set()
        for pattern in ws_roots[d].get("members", []):
            found |= {str(x.relative_to(ROOT)) for x in base.glob(pattern) if (x / "Cargo.toml").exists()}
        for pattern in ws_roots[d].get("exclude", []):
            found -= {str(x.relative_to(ROOT)) for x in base.glob(pattern)}
        return sorted(found)

    member_of = {}
    for root_dir in ws_roots:
        for member in ws_members(root_dir):
            if member != root_dir:
                member_of[member] = root_dir

    def inherited(pkg, key, root_dir):
        v = pkg.get(key)
        if isinstance(v, dict) and v.get("workspace"):
            v = ws_roots.get(root_dir, {}).get("package", {}).get(key) if root_dir is not None else None
        return v

    def dep_tables(c):
        tables = [c.get(k, {}) for k in ("dependencies", "dev-dependencies", "build-dependencies")]
        tables += [t.get("dependencies", {}) for t in c.get("target", {}).values() if isinstance(t, dict)]
        return [t for t in tables if isinstance(t, dict)]

    def dep_names(c):
        # A dependency can be renamed: `laravel = { package = "laravel-rust" }`.
        names = set()
        for table in dep_tables(c):
            for key, spec in table.items():
                names.add(spec.get("package", key) if isinstance(spec, dict) else key)
        return names

    for d, c in crates.items():
        p = ROOT / d
        pkg = c.get("package") if isinstance(c.get("package"), dict) else None
        root_dir = d if d in ws_roots else member_of.get(d)
        if d in ws_roots:
            kind = "workspace-root" if pkg else "workspace-root (virtual)"
        elif d in member_of:
            kind = f"member of {member_of[d]}"
        else:
            kind = "package"
            outer = [r for r in ws_roots if r == "." or d.startswith(r + "/")]
            if outer:
                kind += f" (under workspace {outer[0]} but not in its members)"
        parts = [f"kind={kind}"]
        if pkg:
            has_bin = bool(c.get("bin")) or (p / "src/main.rs").exists() or (p / "src/bin").is_dir()
            has_lib = "lib" in c or (p / "src/lib.rs").exists()
            targets = "+".join(t for t, on in (("bin", has_bin), ("lib", has_lib)) if on) or "none-found"
            if isinstance(c.get("lib"), dict) and c["lib"].get("proc-macro"):
                targets += " (proc-macro)"
            lints = c.get("lints")
            lint_state = ("none" if lints is None else "workspace" if isinstance(lints, dict) and lints.get("workspace")
                          else "own" if lints else "empty (opted out)")
            parts += [f"name={pkg.get('name', '?')}",
                      f"edition={inherited(pkg, 'edition', root_dir) or 'unset'}",
                      f"rust-version={inherited(pkg, 'rust-version', root_dir) or 'unset'}",
                      f"targets={targets}", f"lints={lint_state}",
                      f"publish={'no' if inherited(pkg, 'publish', root_dir) is False else 'yes'}"]
        out(f"rust[{d}]", " ".join(parts))
        if d in ws_roots:
            ws = ws_roots[d]
            members = ws_members(d)
            out(f"rust[{d}].members", ", ".join(members) or "none resolved")
            wp = ws.get("package", {})
            out(f"rust[{d}].workspace_package", " ".join(f"{k}={wp[k]}" for k in ("edition", "rust-version", "publish") if k in wp))
            wl = ws.get("lints")
            if isinstance(wl, dict) and wl:
                out(f"rust[{d}].workspace_lints", " ".join(f"{tool}({len(rules)})" for tool, rules in wl.items() if isinstance(rules, dict)))
                packages = [m for m in members if crates.get(m, {}).get("package")]
                opted = [m for m in packages if isinstance(crates[m].get("lints"), dict) and crates[m]["lints"].get("workspace")]
                out(f"rust[{d}].lints_inherited_by", f"{len(opted)} of {len(packages)} members")
                out(f"rust[{d}].lints_not_inherited_by", ", ".join(m for m in packages if m not in opted))
            else:
                out(f"rust[{d}].workspace_lints", "none")
        # Cargo.lock and rust-toolchain live at the workspace root or the standalone package.
        if d in ws_roots or d not in member_of:
            lock = p / "Cargo.lock"
            tracked = "n/a"
            if lock.exists() and IN_GIT:
                tracked = "yes" if run("git", "ls-files", "--error-unmatch", str(lock.relative_to(ROOT)))[0] == 0 else "no"
            out(f"rust[{d}].lock", f"Cargo.lock tracked={tracked}" if lock.exists() else "no Cargo.lock")
            locked = {}
            if lock.exists():
                for entry in load_toml(lock).get("package", []):
                    locked.setdefault(entry.get("name"), entry.get("version"))
                out(f"rust[{d}].locked_crates", len(load_toml(lock).get("package", [])))
            used = set()
            for member in [d] + (ws_members(d) if d in ws_roots else []):
                used |= dep_names(crates.get(member, {}))
            if d in ws_roots:
                used |= dep_names({"dependencies": ws_roots[d].get("dependencies", {})})
            out(f"rust[{d}].frameworks", ", ".join(f + (f"@{locked[f]}" if locked.get(f) else "") for f in RUST_FRAMEWORKS if f in used))
            for name in ("rust-toolchain.toml", "rust-toolchain"):
                tf = p / name
                if not tf.exists():
                    continue
                tc = load_toml(tf).get("toolchain", {})
                if tc:
                    detail = f"channel={tc.get('channel', 'unset')} components={','.join(tc.get('components', [])) or 'none'}"
                else:  # the legacy file is a bare channel name
                    detail = f"channel={tf.read_text(errors='replace').strip()[:40]} components=none (legacy format)"
                out(f"rust[{d}].toolchain_file", f"{name} {detail}")
                break
            else:
                out(f"rust[{d}].toolchain_file", "none")
    rs = [f for f in FILES if f.endswith(".rs") and not re.search(r"(^|/)(target|vendor)/", f)][:4000]
    unsafe_files, deny_warnings, forbid_unsafe = [], [], 0
    for f in rs:
        try:
            text = (ROOT / f).read_text(errors="replace")
        except OSError:
            continue
        code = re.sub(r"(?m)//.*$", "", text)
        if re.search(r"\bunsafe\s*(\{|fn\b|impl\b|trait\b|extern\b)", code):
            unsafe_files.append(f)
        if re.search(r"#!\[\s*deny\s*\(\s*warnings\s*\)", code):
            deny_warnings.append(f)
        if re.search(r"#!\[\s*forbid\s*\(\s*unsafe_code\s*\)", code):
            forbid_unsafe += 1
    out("rust.source_files", len(rs))
    out("rust.unsafe", f"{len(unsafe_files)} files" + (": " + ", ".join(unsafe_files[:5]) if unsafe_files else ""))
    out("rust.source_deny_warnings", ", ".join(deny_warnings[:5]))
    out("rust.source_forbid_unsafe", forbid_unsafe or None)
    out("rust.doctests", "yes" if any(re.search(r"(?m)^\s*//[/!]\s*```", (ROOT / f).read_text(errors="replace")) for f in rs[:1500]) else "no")
    for f in matching(r"(^|/)\.cargo/config(\.toml)?$", 4):
        cfg = load_toml(ROOT / f)
        alias = cfg.get("alias", {})
        out(f"config.cargo.aliases[{f}]", ", ".join(f'{k}="{v if isinstance(v, str) else " ".join(v)}"' for k, v in alias.items())[:500])
        build = cfg.get("build", {})
        out(f"config.cargo.build_warnings[{f}]", build.get("warnings"))
        flags = [build.get("rustflags")] + [t.get("rustflags") for t in cfg.get("target", {}).values() if isinstance(t, dict)]
        out(f"config.cargo.rustflags[{f}]", "; ".join(x if isinstance(x, str) else " ".join(x) for x in flags if x)[:300])
    # Where the toolchain runs. A project may keep cargo in a container and nowhere else.
    containers = []
    for f in matching(r"(^|/)(Dockerfile|Containerfile)(\.[\w.-]+)?$|\.dockerfile$", 12):
        text = (ROOT / f).read_text(errors="replace")
        images = re.findall(r"(?mi)^FROM\s+(?:--platform=\S+\s+)?(\S*(?:rust|cargo-chef)\S*)", text)
        if images or re.search(r"rustup(-init)?\b|sh\.rustup\.rs", text):
            containers.append(f)
            out(f"rust.container[{f}]", "FROM " + ", ".join(dict.fromkeys(images)) if images else "installs rustup")
    for f in matching(r"^(docker-)?compose(\.[\w-]+)?\.ya?ml$", 6):
        text = (ROOT / f).read_text(errors="replace")
        block = re.search(r"(?ms)^services:\s*$(.*?)(?=^\S|\Z)", text)
        for svc in re.finditer(r"(?ms)^  ([\w.-]+):\s*$(.*?)(?=^  [\w.-]+:\s*$|\Z)", block.group(1) if block else ""):
            body = svc.group(2)
            image = re.search(r"(?m)^\s+image:\s*[\"']?(\S+?)[\"']?\s*$", body)
            dockerfile = re.search(r"(?m)^\s+dockerfile:\s*[\"']?(\S+?)[\"']?\s*$", body)
            context = re.search(r"(?m)^\s+(?:build|context):\s*[\"']?([^\s\"'{]+)[\"']?\s*$", body)
            built_from = None
            if context or dockerfile:
                built_from = os.path.normpath(os.path.join(context.group(1) if context else ".", dockerfile.group(1) if dockerfile else "Dockerfile"))
            if (image and re.search(r"rust|cargo", image.group(1))) or built_from in containers:
                containers.append(f)
                out(f"rust.container[{f}]", f"service={svc.group(1)} " + (f"image={image.group(1)}" if image and not built_from else f"build={built_from}"))
    on_host = bool(shutil.which("cargo"))
    out("rust.toolchain", "host" + (" and container" if containers else "") if on_host
        else "container only (no cargo on PATH): run cargo through the container" if containers
        else "none found (no cargo on PATH, no Rust container): statuses rest on manifests")

out("layers", " ".join(layers))

# --- Environment ------------------------------------------------------------------------
ddev_cfg = ROOT / ".ddev" / "config.yaml"
if ddev_cfg.exists():
    m = re.search(r"^type:\s*(\S+)", ddev_cfg.read_text(), re.M)
    state = "unknown"
    if shutil.which("ddev"):
        code, text = run("ddev", "describe", "-j", timeout=20)
        s = re.search(r'"status"\s*:\s*"([^"]+)"', text)
        state = s.group(1) if s else ("stopped" if code else "unknown")
    out("environment.ddev", f"type={m.group(1) if m else '?'} status={state}")
if any((ROOT / f).exists() for f in ("docker-compose.yml", "docker-compose.yaml", "compose.yaml", "compose.yml")):
    out("environment.compose", "yes")
for f in (".tool-versions", "mise.toml", ".mise.toml", ".nvmrc", ".node-version", ".fvmrc"):
    if (ROOT / f).exists():
        out("environment.version_file", f)

# --- Existing tool configs ---------------------------------------------------------------
def scaffolded(path):
    return bool(webroot) and str(Path(path).parent) in (webroot, ".") and "drupal" in layers and Path(path).name.startswith(".")


CONFIGS = {
    "eslint": r"(^|/)(\.eslintrc(\.[a-z]+)?|eslint\.config\.[cm]?[jt]s)$",
    "oxlint": r"(^|/)(\.oxlintrc\.json|oxlint\.config\.ts)$",
    "oxfmt": r"(^|/)\.oxfmtrc\.jsonc?$",
    "prettier": r"(^|/)(\.prettierrc(\.[a-z]+)?|prettier\.config\.[cm]?js)$",
    "biome": r"(^|/)biome\.jsonc?$",
    "jscpd": r"(^|/)\.jscpd\.json$",
    "fallow": r"(^|/)(\.fallowrc\.jsonc?|\.?fallow\.toml)$",
    "stylelint": r"(^|/)(\.stylelintrc(\.[a-z]+)?|stylelint\.config\.[cm]?js)$",
    "phpstan": r"(^|/)phpstan\.neon(\.dist)?$",
    "phpcs": r"(^|/)\.?phpcs\.xml(\.dist)?$",
    "rector": r"(^|/)rector\.php$",
    "pint": r"(^|/)pint\.json$",
    "ruff": r"(^|/)\.?ruff\.toml$",
    "ty": r"(^|/)ty\.toml$",
    "golangci": r"(^|/)\.golangci\.(ya?ml|toml|json)$",
    "analysis_options": r"(^|/)analysis_options\.yaml$",
    "rustfmt": r"(^|/)\.?rustfmt\.toml$",
    "clippy": r"(^|/)\.?clippy\.toml$",
    "cargo-deny": r"(^|/)(\.cargo/)?deny\.toml$",
    "nextest": r"(^|/)\.config/nextest\.toml$",
    "cargo": r"(^|/)\.cargo/config(\.toml)?$",
    "serena": r"(^|/)\.serena/project\.yml$",
    "mcp": r"(^|/)(\.mcp\.json|\.agents/mcp_config\.json|opencode\.jsonc?|\.codex/config\.toml)$",
}
# Agent guidance files, root only.
for f in ("AGENTS.md", "CLAUDE.md", "GEMINI.md", "ai_best_practices.yaml", "boost.json"):
    if (ROOT / f).exists():
        text = (ROOT / f).read_text(errors="replace")
        marks = [m for m, rx in (("ai-best-practices", r"ai-best-practices"), ("laravel-boost", r"<laravel-boost-guidelines>")) if re.search(rx, text)]
        out(f"agent.{f}", "yes" + (f" (managed: {', '.join(marks)})" if marks else ""))
for d in (".agents/skills", ".agents/rules", ".claude/skills", ".opencode/skills", ".ai/rules", ".ai/guidelines"):
    if (ROOT / d).is_dir():
        out(f"agent.dir[{d}]", len([x for x in (ROOT / d).iterdir()]))
for f, key in ((".mcp.json", "mcpServers"), (".agents/mcp_config.json", "mcpServers"), ("opencode.json", "mcp"), ("opencode.jsonc", "mcp")):
    if (ROOT / f).exists():
        data = load_json(ROOT / f) or {}
        if isinstance(data.get(key), dict) and data[key]:
            out(f"agent.mcp[{f}]", ", ".join(sorted(data[key])))
if (ROOT / ".codex/config.toml").exists():
    codex_mcp = sorted(set(re.findall(r"^\[mcp_servers\.([\w-]+)", (ROOT / ".codex/config.toml").read_text(errors="replace"), re.M)))
    if codex_mcp:
        out("agent.mcp[.codex/config.toml]", ", ".join(codex_mcp))
for name, rx in CONFIGS.items():
    hits = matching(rx, 6)
    own = [h for h in hits if not scaffolded(h)]
    scaf = [h for h in hits if scaffolded(h)]
    out(f"config.{name}", ", ".join(own))
    out(f"config.{name}.scaffolded", ", ".join(scaf))
# Vite+ bundles oxlint and oxfmt and configures them in vite.config.* under `lint` and `fmt`.
for f in sorted(matching(r"(^|/)vite\.config\.[cm]?[jt]s$"), key=lambda p: (p.count("/"), p))[:6]:
    text = (ROOT / f).read_text(errors="replace")
    if not re.search(r"""from\s+["']vite-plus["']""", text):
        continue
    blocks = [b for b in ("lint", "fmt", "test", "run", "staged") if re.search(rf"^\s*{b}\s*:", text, re.M)]
    aware = "yes" if re.search(r"typeAware\s*:\s*true", text) else "no"
    out(f"config.vite-plus[{f}]", f"blocks={' '.join(blocks)} typeAware={aware}")
for f in matching(r"(^|/)\.golangci\.(ya?ml|toml|json)$", 4):
    v = re.search(r"""^["']?version["']?\s*[:=]\s*["']?(\d)""", (ROOT / f).read_text(errors="replace"), re.M)
    out(f"config.golangci.version[{f}]", v.group(1) if v else "1 (no version key)")
for f in matching(r"(^|/)analysis_options\.yaml$", 4):
    ao = (ROOT / f).read_text(errors="replace")
    inc = re.search(r"^include:\s*(\S+)", ao, re.M)
    strict = [k for k in ("strict-casts", "strict-inference", "strict-raw-types") if re.search(rf"^\s+{k}:\s*true\b", ao, re.M)]
    top_plugins_block = re.search(r"^plugins:\s*$(.*?)(?=^[a-zA-Z0-9_-]+:|\Z)", ao, re.M | re.S)
    top_plugins = re.findall(r"^  (?:-\s*)?([a-zA-Z0-9_]+)", top_plugins_block.group(1), re.M) if top_plugins_block else []
    analyzer_block = re.search(r"^analyzer:\s*$(.*?)(?=^[a-zA-Z0-9_-]+:|\Z)", ao, re.M | re.S)
    legacy_plugins_block = re.search(r"^  plugins:\s*$(.*?)(?=^  [a-zA-Z0-9_-]+:|\Z)", analyzer_block.group(1), re.M | re.S) if analyzer_block else None
    legacy_plugins = re.findall(r"^\s+-\s*([a-zA-Z0-9_]+)", legacy_plugins_block.group(1), re.M) if legacy_plugins_block else []
    details = []
    if inc:
        details.append(f"include={inc.group(1)}")
    if strict:
        details.append(f"strict={' '.join(strict)}")
    if top_plugins:
        details.append(f"plugins={' '.join(top_plugins)}")
    if legacy_plugins:
        details.append(f"legacy_plugins={' '.join(legacy_plugins)}")
    out(f"config.analysis_options.details[{f}]", " ".join(details) if details else "empty")
py = (ROOT / "pyproject.toml").read_text() if (ROOT / "pyproject.toml").exists() else ""
for t in ("ruff", "ty", "mypy", "pyright"):
    if re.search(rf"^\[tool\.{t}", py, re.M):
        out(f"config.{t}", "pyproject.toml")

# --- How tools are already run ---------------------------------------------------------
ORCH = {
    "grumphp": r"(^|/)grumphp\.ya?ml(\.dist)?$",
    "husky": r"(^|/)\.husky/",
    "lefthook": r"(^|/)lefthook\.ya?ml$",
    "pre-commit": r"(^|/)\.pre-commit-config\.yaml$",
    "gulp": r"(^|/)gulpfile\.[cm]?[jt]s$",
    "githooks-dir": r"^\.githooks/",
    "makefile": r"^(GNU)?[Mm]akefile$",
    "justfile": r"^\.?[Jj]ustfile$",
    "melos": r"^melos\.ya?ml$",
    "github-actions": r"^\.github/workflows/",
    "gitlab-ci": r"^\.gitlab-ci\.yml$",
    "bitbucket": r"^bitbucket-pipelines\.yml$",
    "phpmd": r"(^|/)phpmd\.xml(\.dist)?$",
    "phpunit": r"(^|/)phpunit\.xml(\.dist)?$",
    "twigcs": r"(^|/)\.twig[-_]?cs.*$",
}
for name, rx in ORCH.items():
    out(f"orchestrator.{name}", ", ".join(matching(rx, 4)))
for f in ("mise.toml", ".mise.toml"):
    if not (ROOT / f).exists():
        continue
    mise = (ROOT / f).read_text(errors="replace")
    out(f"orchestrator.mise-tasks[{f}]", " ".join(re.findall(r"^\[tasks\.([\w:-]+)\]", mise, re.M))[:300])
    tools = re.search(r"^\[tools\]\s*$(.*?)(?=^\[|\Z)", mise, re.M | re.S)
    if tools:
        out(f"environment.mise-tools[{f}]", ", ".join(re.findall(r"""^\s*["']?([^"'=\s#]+)["']?\s*=""", tools.group(1), re.M))[:400])
if IN_GIT:
    out("orchestrator.git-hooks-path", run("git", "config", "core.hooksPath")[1])
if "rust" in layers:
    # Which cargo commands something already runs, and the Rust actions CI uses.
    runners = matching(r"^\.github/workflows/|^\.gitlab-ci\.yml$|^bitbucket-pipelines\.yml$|^(GNU)?[Mm]akefile$|^\.?[Jj]ustfile$"
                       r"|^\.?mise\.toml$|^lefthook\.ya?ml$|^\.pre-commit-config\.yaml$|^\.githooks/|^\.husky/[^_/]+$|^package\.json$", 30)
    for f in runners:
        text = (ROOT / f).read_text(errors="replace")
        cmds = list(dict.fromkeys(re.findall(rf"\bcargo\s+(?:\+\S+\s+)?((?:{CARGO_SUBCOMMANDS})\b)", text)))
        actions = list(dict.fromkeys(re.findall(r"uses:\s*((?:dtolnay/rust-toolchain|actions-rust-lang/[\w-]+|Swatinem/rust-cache|taiki-e/install-action|EmbarkStudios/cargo-deny-action|rustsec/audit-check)@\S+)", text)))
        locked = " locked=yes" if re.search(r"--(locked|frozen)\b", text) else ""
        if cmds or actions:
            out(f"orchestrator.cargo[{f}]", ("cargo " + " ".join(cmds) if cmds else "") + locked + (" actions: " + " ".join(actions) if actions else ""))

# --- Gitignore rules that change where configs can live --------------------------------
if IN_GIT:
    candidates = ["phpstan.neon.dist", "phpcs.xml.dist", ".jscpd.json", ".fallowrc.json",
                  ".oxlintrc.json", "stylelint.config.mjs", ".mcp.json", ".serena/project.yml", ".golangci.yml"]
    if webroot and webroot != ".":
        candidates += [f"{webroot}/core/x", f"{webroot}/modules/contrib/x", f"{webroot}/sites/default/files/x"]
    if "dart" in layers:
        candidates += [".dart_tool/x"]
    if "rust" in layers:
        candidates += ["target/x", "Cargo.lock", "deny.toml"]
    ignored = [c.removesuffix("/x") for c in candidates
               if run("git", "check-ignore", "-q", "--no-index", c)[0] == 0]
    out("gitignore.ignores", ", ".join(ignored))

# --- Machine ----------------------------------------------------------------------------
for b in ("node", "npm", "pnpm", "composer", "php", "uv", "serena", "claude", "go",
          "dart", "flutter", "fvm",
          "cargo", "rustc", "rustup", "rust-analyzer", "cargo-deny", "cargo-nextest", "cargo-shear",
          "cargo-machete", "cargo-binstall", "just", "docker",
          "laravel-lsp", "intelephense", "phpactor", "ddev", "semble", "gopls", "golangci-lint", "mise"):
    out(f"bin.{b}", "yes" if shutil.which(b) else "no")
if shutil.which("serena"):
    out("bin.serena.version", run("serena", "--version")[1].removeprefix("Serena ").strip())
if shutil.which("golangci-lint"):
    v = re.search(r"version\s+v?(\S+)", run("golangci-lint", "version")[1])
    out("bin.golangci-lint.version", v.group(1) if v else None)
if shutil.which("rustc"):
    v = re.search(r"rustc\s+(\S+)", run("rustc", "--version")[1])
    out("bin.rustc.version", v.group(1) if v else None)
if shutil.which("dart"):
    try:
        r = subprocess.run(["dart", "--version"], cwd=ROOT, capture_output=True, text=True, timeout=10)
        dv = re.search(r"Dart SDK version:\s*(\S+)", (r.stdout or "") + (r.stderr or ""))
        out("bin.dart.version", dv.group(1) if dv else None)
    except (OSError, subprocess.TimeoutExpired):
        pass
