// The hook for agents that run hooks as commands, as a plain Node script
// (Node 22.18 or newer runs it through type stripping). It counts the shell
// commands of a session that authenticate, and when a run of them reaches the
// threshold it gives the model a reminder. It never denies, asks or rewrites.
// Anything it cannot read or write lets the call through with no output.
//
//   --agent codex                 PostToolUse: the reminder goes back as
//                                 additional context.
//   --agent antigravity           PreToolUse: Antigravity has no context
//                                 field there, so the reminder is left in a
//                                 file for the next step.
//   --agent antigravity --inject  PreInvocation: a waiting reminder becomes a
//                                 system message, once.

import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { record, reminder, targets, type Seen } from './calls.ts'

const NAME = 'batch-interactive-calls'
const STALE_MS = 24 * 60 * 60_000

export type Agent = 'codex' | 'antigravity'

// A shell call, whichever agent it came from.
export type Call = { session: string; command?: string }

const text = (value: unknown): string =>
  Array.isArray(value) ? value.join(' ') : typeof value === 'string' ? value : ''

const fields = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}

// A session id as a file name.
const safe = (id: string): string => id.replace(/[^\w.-]/g, '_').slice(0, 120) || 'session'

// Codex: `{ session_id, tool_name: "Bash", tool_input: { command } }`.
// Antigravity: `{ conversationId, toolCall: { name: "run_command", args: {
// CommandLine } } }`.
export const callOf = (agent: Agent, input: unknown): Call => {
  const raw = fields(input)

  if (agent === 'antigravity') {
    const call = fields(raw.toolCall)
    const command = text(call.name) === 'run_command' ? text(fields(call.args).CommandLine) : undefined

    return { session: safe(text(raw.conversationId)), command }
  }

  const command = text(raw.tool_name) === 'Bash' ? text(fields(raw.tool_input).command) : undefined

  return { session: safe(text(raw.session_id)), command }
}

// Where counts live between hook runs: the user's runtime folder, which a
// logout clears, else the temporary folder. The Antigravity hooks.json tests
// for `pending/` in the same place before it starts Node.
export const stateDir = (env: NodeJS.ProcessEnv = process.env): string =>
  join(env.XDG_RUNTIME_DIR || env.TMPDIR || tmpdir(), NAME)

const readSeen = (path: string): Seen => {
  try {
    return fields(JSON.parse(readFileSync(path, 'utf8'))) as Seen
  } catch {
    return {}
  }
}

const prune = (dir: string, now: number): void => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const stat = statSync(path)
    if (stat.isFile() && now - stat.mtimeMs > STALE_MS) rmSync(path, { force: true })
  }
}

// Count the call. Answers the reminder when it is due.
export const count = (agent: Agent, call: Call, dir: string, now: number): string | undefined => {
  if (call.command === undefined) return undefined
  const found = targets(call.command)
  if (found.length === 0) return undefined

  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const path = join(dir, `${agent}-${call.session}.json`)
  const seen = readSeen(path)
  const due = record(seen, found, now)
  writeFileSync(path, JSON.stringify(seen), { mode: 0o600 })
  if (due.length === 0) return undefined

  prune(dir, now)

  return reminder(NAME, due)
}

const pendingPath = (dir: string, session: string): string => join(dir, 'pending', session)

export const leave = (dir: string, session: string, message: string): void => {
  mkdirSync(join(dir, 'pending'), { recursive: true, mode: 0o700 })
  writeFileSync(pendingPath(dir, session), message, { mode: 0o600 })
}

// The reminder waiting for this session, taken so it is given once.
export const take = (dir: string, session: string): string | undefined => {
  const path = pendingPath(dir, session)
  try {
    const message = readFileSync(path, 'utf8')
    rmSync(path, { force: true })

    return message === '' ? undefined : message
  } catch {
    return undefined
  }
}

// Run as the hook, not when a test imports it.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const flag = process.argv.indexOf('--agent')
    const agent: Agent = process.argv[flag + 1] === 'antigravity' ? 'antigravity' : 'codex'
    const input: unknown = JSON.parse(readFileSync(0, 'utf8'))
    const dir = stateDir()

    if (process.argv.includes('--inject')) {
      const message = take(dir, safe(text(fields(input).conversationId)))
      if (message !== undefined) {
        process.stdout.write(JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: message } }] }))
      }
    } else {
      const call = callOf(agent, input)
      const message = count(agent, call, dir, Date.now())
      if (message !== undefined && agent === 'antigravity') leave(dir, call.session, message)
      if (message !== undefined && agent === 'codex') {
        process.stdout.write(
          JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: message } }),
        )
      }
    }
  } catch {
    // Unreadable input or an unwritable folder: say nothing.
  }
}
