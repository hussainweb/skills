import type { BeadsState, SyncState } from './types'

export type Bead = { id: string; title: string; updated_at?: string; defer_until?: string }

// A bd command's JSON output as rows, or undefined when it is not a list.
export const parseBeads = (stdout: string): Bead[] | undefined => {
  try {
    const rows: unknown = JSON.parse(stdout)

    return Array.isArray(rows) ? (rows as Bead[]) : undefined
  } catch {
    return undefined
  }
}

// How many memories `bd memories --json` lists, or undefined when the output
// is not an object keyed by memory name. Each memory's value is its text; the
// object also carries metadata such as `schema_version`, which is not a
// memory, so only string values count.
export const countMemories = (stdout: string): number | undefined => {
  try {
    const memories: unknown = JSON.parse(stdout)

    return memories !== null && typeof memories === 'object' && !Array.isArray(memories)
      ? Object.values(memories).filter((value) => typeof value === 'string').length
      : undefined
  } catch {
    return undefined
  }
}

export type Storage = { mode: 'embedded' } | { mode: 'server'; server: string } | { mode: 'other' }

// How the workspace stores its beads, from `bd context --json`, which reads the
// config files without opening the database, so it answers even when a Dolt
// server is down. A context without `dolt_mode` comes from a bd that predates
// the modes and was embedded.
export const parseStorage = (stdout: string): Storage | undefined => {
  try {
    const context: unknown = JSON.parse(stdout)

    if (context === null || typeof context !== 'object' || 'error' in context) {
      return undefined
    }

    const { dolt_mode: mode, server_host: host, server_port: port } = context as {
      dolt_mode?: unknown
      server_host?: unknown
      server_port?: unknown
    }

    if (mode === undefined || mode === 'embedded') return { mode: 'embedded' }
    if (mode === 'server') {
      const server = typeof host === 'string' ? host : 'server'

      return { mode: 'server', server: typeof port === 'number' ? `${server}:${port}` : server }
    }

    return { mode: 'other' }
  } catch {
    return undefined
  }
}

// A rough token count for text, at about four characters a token: close
// enough to tell a lean `bd prime` from one that crowds the context.
export const estimateTokens = (text: string): number => Math.round(text.length / 4)

export const formatTokens = (tokens: number): string =>
  tokens < 1000 ? `${tokens}` : `${(tokens / 1000).toFixed(1).replace(/\.0$/, '')}k`

export const summariseBeads = (
  inProgress: Bead[],
  ready: number,
  deferred: Bead[],
  now: number,
  memories?: number,
  primeTokens?: number,
): BeadsState => {
  const latest = [...inProgress].sort((a, b) =>
    (b.updated_at ?? '').localeCompare(a.updated_at ?? ''),
  )[0]

  return {
    latest: latest === undefined ? undefined : { id: latest.id, title: latest.title },
    others: Math.max(0, inProgress.length - 1),
    ready,
    due: deferred.filter(b => b.defer_until !== undefined && Date.parse(b.defer_until) <= now)
      .length,
    memories,
    primeTokens,
  }
}

// What bin/bd-sync-report printed: one "key: value" line per fact.
export type SyncReport = {
  state: string
  ahead?: number
  behind?: number
  incoming: string[]
  outgoing: string[]
  notes: string[]
}

const count = (value: string): number | undefined => (/^\d+$/.test(value) ? Number(value) : undefined)

// The report, or undefined when the output has no state line: the script did
// not run, or something else answered in its place.
export const parseSyncReport = (stdout: string): SyncReport | undefined => {
  const report: SyncReport = { state: '', incoming: [], outgoing: [], notes: [] }

  for (const line of stdout.split('\n')) {
    const at = line.indexOf(': ')

    if (at === -1) continue

    const key = line.slice(0, at)
    const value = line.slice(at + 2).trim()

    if (key === 'state') report.state = value
    else if (key === 'ahead') report.ahead = count(value)
    else if (key === 'behind') report.behind = count(value)
    else if (key === 'in') report.incoming.push(value)
    else if (key === 'out') report.outgoing.push(value)
    else if (key === 'note') report.notes.push(value)
  }

  return report.state === '' ? undefined : report
}

const SYNC_STATES = ['ok', 'offline', 'conflict', 'error'] as const

// Whether the run got to look at the remote at all. Another sync held the
// database (busy), it was only started (started), or the check itself failed
// (unknown): none of those says anything about the remote.
export const hasReading = (report: SyncReport | undefined): report is SyncReport =>
  report !== undefined && !['busy', 'started', 'unknown'].includes(report.state)

// Where a report leaves the row. A report that says nothing about the remote
// (no beads here, a Dolt server, no remote yet) clears it; one from a run
// that did not get to look (another sync held the database) keeps what the
// row had.
//
// `isCheck` marks a report from `status`, which only counts: it cannot know
// that the last sync halted. So a conflict or a failure stays on the row, with
// the new counts, until a sync goes through or the two sides are level again.
export const syncStateOf = (
  report: SyncReport,
  prev: SyncState | null,
  isCheck = false,
): SyncState | null => {
  if (!hasReading(report)) return prev

  const state = SYNC_STATES.find(s => s === report.state)

  if (state === undefined) return null

  const next: SyncState = { state, ahead: report.ahead ?? 0, behind: report.behind ?? 0 }
  const isHalted = prev?.state === 'conflict' || prev?.state === 'error'
  const isLevel = next.ahead === 0 && next.behind === 0

  return isCheck && isHalted && state === 'ok' && !isLevel ? { ...next, state: prev.state } : next
}

// How long a reading of the remote stands before the row asks again. Asking
// costs a network round trip of a second or two, so it is rationed, and
// rationed harder while the remote does not answer.
export const SYNC_CHECK_MS = 5 * 60_000
export const SYNC_CHECK_OFFLINE_MS = 15 * 60_000
// A run that did not get to look is tried again sooner.
export const SYNC_RETRY_MS = 60_000

// The bd subcommands that change the database, each a commit the remote does
// not have yet, with what follows on the command line up to the next command.
const BD_CHANGE =
  /(?:^|[\s;&|(])bd\s+(note|comments?|create|q|update|edit|close|reopen|defer|undefer|dep|link|label|tag|assign|unclaim|priority|delete|duplicate|supersede|set-state|rename|todo|import|promote|remember|forget)\b([^;&|\n]*)/g

// The forms of those that only read: asking for help, and the listing
// subcommands of the ones that have any.
const ASKS_HELP = /(?:^|\s)(?:--help|-h)(?:\s|$)/
const READS: Record<string, RegExp> = {
  dep: /^\s+(?:list|tree|cycles)\b/,
  label: /^\s+(?:list|list-all)\b/,
  comments: /^\s+(?!add\b)/,
  todo: /^\s*(?:list\b|$)/,
}

// How many writes a command line makes, as far as its text tells: a write
// that failed still counts, which costs one sync with nothing to send.
export const countBdChanges = (command: string): number =>
  [...command.matchAll(BD_CHANGE)].filter(
    ([, verb = '', rest = '']) => !ASKS_HELP.test(rest) && READS[verb]?.test(rest) !== true,
  ).length

// A bd command that talks to the remote itself, after which the row's reading
// is out of date whatever its age.
const BD_REMOTE = /(?:^|[\s;&|(])bd\s+(?:sync|dolt\s+(?:push|pull))\b/

export const talksToRemote = (command: string): boolean => BD_REMOTE.test(command)

// What the row says about the remote, and whether it wants attention.
export const syncLabel = (sync: SyncState): { text: string; isWarning: boolean } => {
  const arrows = [sync.ahead > 0 ? `↑${sync.ahead}` : '', sync.behind > 0 ? `↓${sync.behind}` : '']
    .filter(a => a !== '')
    .join(' ')

  if (sync.state === 'conflict') return { text: 'sync conflict', isWarning: true }
  if (sync.state === 'error') return { text: 'sync failed', isWarning: true }
  if (sync.state === 'offline') return { text: arrows === '' ? 'offline' : `offline ${arrows}`, isWarning: false }

  return arrows === '' ? { text: '✓ synced', isWarning: false } : { text: arrows, isWarning: sync.behind > 0 }
}

// What a sync is worth saying aloud, or undefined when nothing moved and
// nothing went wrong: the row already shows that.
export const describeSync = (report: SyncReport): string | undefined => {
  if (report.state === 'conflict') return 'Beads sync halted on a merge conflict; nothing was pushed'
  if (report.state === 'error') return 'Beads sync failed; run bd sync to see why'

  const moved = [
    report.incoming.length > 0 ? `${report.incoming.length} in` : '',
    report.outgoing.length > 0 ? `${report.outgoing.length} out` : '',
  ].filter(m => m !== '')

  return report.state === 'ok' && moved.length > 0 ? `Beads sync: ${moved.join(', ')}` : undefined
}

// The pre-compaction checkpoint. Before a compaction drops what only the
// conversation knows, the plugin gives the model one turn to put it in beads.
// It never compacts on its own. It runs ahead of the auto-compaction the
// user's settings would start anyway; it holds a /compact the user typed for
// that one turn, then finishes it; and it holds an idle compaction (the one
// Claude Code runs about 54 minutes into an idle session, before the prompt
// cache expires), whose own retry, once the cache has gone quiet again, goes
// through.

// An automatic compaction this long after the last turn is an idle one. One
// at the auto-compact point comes during a turn or right after it.
export const IDLE_COMPACTION_MS = 20 * 60_000

// Below this share of the window a session is nowhere near compacting, so the
// itemized usage, which costs a local estimate, is not asked for.
export const CHECKPOINT_FLOOR_PERCENT = 40

// Whether the conversation is close enough to the user's auto-compact point
// for the checkpoint: `at` is a percentage of that point. With auto-compact
// off there is no point to run ahead of, and a /compact the user types is
// held instead.
export const isNearAutoCompact = (
  usage: { isAutoCompactEnabled: boolean; autoCompactThreshold?: number; totalTokens: number },
  at: number,
): boolean =>
  usage.isAutoCompactEnabled &&
  usage.autoCompactThreshold !== undefined &&
  usage.totalTokens >= (usage.autoCompactThreshold * at) / 100

// The bd subcommands that write, counted in the checkpoint's report.
const BD_WRITE = /(?:^|[\s;&|(])bd\s+(?:note|comment|create|q|update|defer|dep|remember)\b/g

export const countBdWrites = (command: string): number => command.match(BD_WRITE)?.length ?? 0

export const CHECKPOINT_PROMPT = `Beads checkpoint: this conversation is about to be compacted, and the summary will drop detail. Record in beads, now, whatever this conversation knows that beads does not, so a fresh agent could continue from \`bd prime\` and \`bd show <id>\` alone:

- For each bead with work left (claimed, in progress or touched here), add a dated resume note with \`bd comment <id> "..."\`: what is done (with commit hashes), what is left, the very next step, how to verify it, and anything uncommitted. Never write to the notes field (\`bd note\`, \`--append-notes\`, \`--notes\`): it is one field, and a second machine writing to it blocks syncing.
- Create beads (\`bd create\`) for new work found and for work deliberately postponed, with the reason; use \`--deps discovered-from:<id>\` where it came out of another bead, and \`--deps parent-child:<epic>\` to put one under an epic, never \`--parent\` (its numbered ids collide with another machine's).
- Record decisions made, and open questions with the options discussed, as comments on the beads they belong to.

Only comment and create. Don't close beads, change their status, add memories, commit or push: those wait for the user's /beads-handoff. Run \`bd show <id>\` first where you need to see what a bead already says, in its notes and its comments. Ask nothing; if there is nothing to record, say so. End with one line listing the beads you wrote to.`

export const COMPACT_INSTRUCTIONS =
  'This project tracks work in beads (bd). Keep every bead ID this conversation created, claimed, noted or closed, with its current state and the next step on it, and point to `bd show <id>` for detail rather than restating what the beads say.'

// The user's own instructions for the summary come first, then the plugin's.
// Adding them twice changes nothing.
export const withBeadInstructions = (instructions?: string): string =>
  instructions === undefined || instructions.trim() === ''
    ? COMPACT_INSTRUCTIONS
    : instructions.includes(COMPACT_INSTRUCTIONS)
      ? instructions
      : `${instructions}\n\n${COMPACT_INSTRUCTIONS}`

export const describeWrites = (writes: number): string =>
  writes === 0 ? 'nothing new to record' : `${writes} bd ${writes === 1 ? 'write' : 'writes'}`
