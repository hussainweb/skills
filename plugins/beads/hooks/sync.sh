#!/usr/bin/env sh
# Pull the Dolt remote on session start in the session's workspace, then emit
# an empty JSON object for Antigravity's strict protojson stdout parser.
# Antigravity runs plugin command hooks with PWD set to the directory holding
# hooks.json, passing the session workspace on stdin as JSON.

input=$(cat)
dir=""

if [ -n "$input" ]; then
  if command -v python3 >/dev/null 2>&1; then
    dir=$(printf '%s' "$input" | python3 -c '
import json, sys
try:
    d = json.load(sys.stdin)
    ws = d.get("workspacePaths") or []
    print(d.get("cwd") or (ws[0] if ws else ""))
except Exception:
    pass
')
  elif command -v node >/dev/null 2>&1; then
    dir=$(printf '%s' "$input" | node -e '
let s = "";
process.stdin.on("data", c => s += c).on("end", () => {
  try {
    const d = JSON.parse(s);
    console.log(d.cwd || (Array.isArray(d.workspacePaths) && d.workspacePaths[0]) || "");
  } catch {}
});
')
  fi
fi

# Without a workspace, PWD is the plugin's own folder: pulling there would touch
# whatever repository the plugin happens to be installed in.
if [ -z "$dir" ] || [ ! -d "$dir" ] || ! cd "$dir"; then
  printf '{}\n'
  exit 0
fi

root=$(git rev-parse --show-toplevel 2>/dev/null || printf '.')
# Only an embedded database lags its remote. On a central Dolt server
# (dolt_mode "server") every write is already there, and a pull would run
# inside the server against its own remote. bd context reads only the config
# files, so this check answers even when the server is down. A bd that predates
# dolt_mode prints none, and was embedded.
if [ -d "$root/.beads" ] && command -v bd >/dev/null 2>&1; then
  mode=$(cd "$root" && bd context --json 2>/dev/null | grep -o '"dolt_mode": *"[a-z-]*"' | sed 's/.*"\([a-z-]*\)"$/\1/')
  if [ -z "$mode" ] || [ "$mode" = embedded ]; then
    (cd "$root" && bd dolt pull --quiet >/dev/null 2>&1) || true
  fi
fi

printf '{}\n'
