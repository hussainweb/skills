#!/usr/bin/env sh
# Tests bd-sync-report against a stand-in `bd`, so every outcome of a sync can
# be produced without a remote: run it from anywhere, it exits 1 on a failure.

set -u

here=$(cd "$(dirname "$0")" && pwd)
script=$here/../bd-sync-report
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/bin" "$work/repo/.beads" "$work/plain"
git -C "$work/repo" init -q

# The stand-in answers from the environment: FAKE_MODE, FAKE_SYNC_EXIT,
# FAKE_SYNC_JSON, FAKE_REACHABLE, FAKE_AHEAD, FAKE_BEHIND, and a head commit
# that changes once a sync has run.
cat > "$work/bin/bd" <<'BD'
#!/usr/bin/env sh
case "$1 ${2-}" in
  "context --json") printf '{"dolt_mode": "%s"}\n' "${FAKE_MODE:-embedded}" ;;
  "vc status")
    if [ -f "$FAKE_STATE/synced" ]; then printf '{"commit": "after000"}\n'; else printf '{"commit": "before00"}\n'; fi
    ;;
  "federation status")
    [ "${FAKE_PEERS-1}" = 0 ] && { printf '{"peers": []}\n'; exit 0; }
    if [ -f "$FAKE_STATE/synced" ] && [ "${FAKE_SYNC_EXIT:-0}" = 0 ]; then a=0; b=0; else a=${FAKE_AHEAD:-0}; b=${FAKE_BEHIND:-0}; fi
    printf '{"peers": [{"Reachable": %s, "Status": {"LocalAhead": %s, "LocalBehind": %s}}]}\n' "${FAKE_REACHABLE:-true}" "$a" "$b"
    ;;
  "diff origin/main") printf '\n+ Added (2):\n  + t-out: Made here\n  + t-in: Came from elsewhere\n' ;;
  "diff before00") printf '\n+ Added (1):\n  + t-in: Came from elsewhere\n\n~ Modified (1):\n  ~ t-old (status: open -> closed)\n' ;;
  "sync --no-adopt")
    : > "$FAKE_STATE/synced"
    printf '%s\n' "${FAKE_SYNC_JSON:-{\"status\": \"ok\"\}}"
    exit "${FAKE_SYNC_EXIT:-0}"
    ;;
  *) exit 1 ;;
esac
BD
chmod +x "$work/bin/bd"

failures=0

# check <name> <expected output> <expected exit> [VAR=value ...] -- [script args]
check() {
  name=$1
  want=$2
  want_exit=$3
  shift 3
  rm -rf "$work/state"
  mkdir -p "$work/state"
  vars=
  while [ "$1" != -- ]; do
    vars="$vars $1"
    shift
  done
  shift
  # shellcheck disable=SC2086
  got=$(cd "$work/repo" && env PATH="$work/bin:$PATH" FAKE_STATE="$work/state" $vars "$script" "$@" 2>&1)
  got_exit=$?
  if [ "$got" = "$want" ] && [ "$got_exit" = "$want_exit" ]; then
    printf 'ok    %s\n' "$name"
  else
    failures=$((failures + 1))
    printf 'FAIL  %s\n--- wanted (exit %s)\n%s\n--- got (exit %s)\n%s\n' "$name" "$want_exit" "$want" "$got_exit" "$got"
  fi
}

check "a sync lists what came in and what went out, and ends level" \
"state: ok
ahead: 0
behind: 0
in: + t-in: Came from elsewhere
in: ~ t-old (status: open -> closed)
out: + t-out: Made here" 0 FAKE_AHEAD=1 FAKE_BEHIND=2 --

check "status reports the counts and syncs nothing" \
"state: ok
ahead: 1
behind: 2" 0 FAKE_AHEAD=1 FAKE_BEHIND=2 -- status

check "status says offline when the remote does not answer" \
"state: offline
ahead: 3
behind: 0" 0 FAKE_AHEAD=3 FAKE_REACHABLE=false -- status

check "a merge conflict names the tables and exits 2" \
"state: conflict
ahead: 1
behind: 2
note: bd sync halted on a merge conflict in issues,child_counters; nothing was pushed and no local work was lost. It halts the same way until the two histories are reconciled by hand." 2 \
  FAKE_AHEAD=1 FAKE_BEHIND=2 FAKE_SYNC_EXIT=2 'FAKE_SYNC_JSON={"conflicts":["issues","child_counters"],"status":"conflict"}' --

check "a failed sync with the remote unreachable is offline, not an error" \
"state: offline
ahead: 4
behind: 0
note: the remote could not be reached; local writes stay here until the next sync" 0 \
  FAKE_AHEAD=4 FAKE_REACHABLE=false FAKE_SYNC_EXIT=1 FAKE_SYNC_JSON= --

check "a failed sync with the remote answering is an error and exits 1" \
"state: error
ahead: 4
behind: 0
note: bd sync failed (exit 1) although the remote answers; run bd sync to see why" 1 \
  FAKE_AHEAD=4 FAKE_SYNC_EXIT=1 FAKE_SYNC_JSON= --

check "retries exhausted is busy, and not an error" \
"state: busy
ahead: 1
behind: 0
note: the sync did not finish in time (another writer, or a slow remote); nothing was pushed, and the next run tries again" 0 \
  FAKE_AHEAD=1 FAKE_SYNC_EXIT=3 'FAKE_SYNC_JSON={"status":"retry"}' --

check "with no Dolt remote there is nothing to sync" \
"state: skipped
note: no Dolt remote yet; the first bd dolt push sets one up" 0 'FAKE_SYNC_JSON={"status":"no-remote"}' --

check "on a Dolt server there is nothing to sync" \
"state: skipped
note: beads are on a Dolt server; there is nothing to sync" 0 FAKE_MODE=server --

check "outside a beads workspace there is nothing to sync" \
"state: skipped
note: not a beads workspace" 0 -- "$work/plain"

mkdir "$work/repo/.git/beads-sync.lock"
check "a second run beside a running one stands down" \
"state: busy
note: another sync is running" 0 --
rmdir "$work/repo/.git/beads-sync.lock"

check "an unknown option is refused" \
"bd-sync-report: unknown option --nope" 64 -- --nope

[ "$failures" = 0 ] || exit 1
