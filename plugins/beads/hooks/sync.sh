#!/usr/bin/env sh
# Sync with the Dolt remote on session start in the session's workspace, then emit
# an empty JSON object for Antigravity's strict protojson stdout parser.
# Antigravity runs plugin command hooks with PWD set to the directory holding
# hooks.json, passing the session workspace on stdin as JSON.

# Resolved now: the hook changes directory before it needs the script.
plugin=$(cd "$(dirname "$0")/.." && pwd)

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

# bd-sync-report finds the repository, skips what has nothing to sync (no
# beads, a Dolt server, no remote yet), pulls and pushes. It runs on its own:
# the hook has ten seconds, a slow remote takes longer, and the report has
# nowhere to go here anyway, as stdout belongs to the JSON below.
"$plugin/bin/bd-sync-report" sync --detach "$dir" >/dev/null 2>&1 || true

printf '{}\n'
