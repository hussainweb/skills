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

if [ -n "$dir" ] && [ -d "$dir" ]; then
  cd "$dir" || true
fi

root=$(git rev-parse --show-toplevel 2>/dev/null || printf '.')
if [ -d "$root/.beads" ] && command -v bd >/dev/null 2>&1; then
  (cd "$root" && bd dolt pull --quiet >/dev/null 2>&1) || true
fi

printf '{}\n'
