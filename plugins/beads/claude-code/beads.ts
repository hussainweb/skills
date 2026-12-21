import type { BeadsState } from './types'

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
const BD_WRITE = /(?:^|[\s;&|(])bd\s+(?:note|create|q|update|defer|dep|remember)\b/g

export const countBdWrites = (command: string): number => command.match(BD_WRITE)?.length ?? 0

export const CHECKPOINT_PROMPT = `Beads checkpoint: this conversation is about to be compacted, and the summary will drop detail. Record in beads, now, whatever this conversation knows that beads does not, so a fresh agent could continue from \`bd prime\` and \`bd show <id>\` alone:

- For each bead with work left (claimed, in progress or touched here), append a dated resume note with \`bd note <id> "..."\`: what is done (with commit hashes), what is left, the very next step, how to verify it, and anything uncommitted. Never pass \`--notes\`, which replaces the notes field.
- Create beads (\`bd create\`) for new work found and for work deliberately postponed, with the reason; use \`--deps discovered-from:<id>\` where it came out of another bead.
- Record decisions made, and open questions with the options discussed, as notes on the beads they belong to.

Only append and create. Don't close beads, change their status, add memories, commit or push: those wait for the user's /beads-handoff. Run \`bd show <id>\` first where you need to see what a bead already says. Ask nothing; if there is nothing to record, say so. End with one line listing the beads you wrote to.`

export const COMPACT_INSTRUCTIONS =
  'This project tracks work in beads (bd). Keep every bead ID this conversation created, claimed, noted or closed, with its current state and the next step on it, and point to `bd show <id>` for detail rather than restating bead notes.'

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
