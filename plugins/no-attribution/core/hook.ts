// The PreToolUse hook for agents that run hooks as commands: the same check
// as the Claude Code mod, as a plain Node script (Node 22.18 or newer runs it
// through type stripping). `--agent codex` or `--agent antigravity` picks the
// input and output shape. It only ever denies; it never rewrites a command, a
// file or a post. Anything it cannot read lets the call through, so a bug
// here never stops a commit.

import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  denial,
  findAttribution,
  isForgeWrite,
  messageFiles,
  publishes,
  strings,
} from './attribution.ts'

const MAX_BYTES = 256 * 1024

// A tool call, whichever agent it came from.
export type Call = {
  tool: string
  // The shell command, for a shell tool; undefined for any other tool.
  command?: string
  args: unknown
  cwd: string
}

export type Agent = 'codex' | 'antigravity'

const text = (value: unknown): string =>
  Array.isArray(value) ? value.join(' ') : typeof value === 'string' ? value : ''

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}

// Codex: `{ tool_name, tool_input: { command }, cwd }`, the shell named
// `Bash`, older shells passing an argv. Antigravity: `{ toolCall: { name,
// args: { CommandLine } }, cwd }`, the shell named `run_command`.
export const callOf = (agent: Agent, input: unknown): Call => {
  const raw = record(input)
  const cwd = typeof raw.cwd === 'string' ? raw.cwd : process.cwd()

  if (agent === 'antigravity') {
    const call = record(raw.toolCall)
    const tool = text(call.name)
    const args = record(call.args)

    return { tool, command: tool === 'run_command' ? text(args.CommandLine) : undefined, args, cwd }
  }

  const tool = text(raw.tool_name)
  const args = record(raw.tool_input)

  return { tool, command: tool === 'Bash' ? text(args.command) : undefined, args, cwd }
}

const readText = (path: string): string => {
  try {
    return statSync(path).size > MAX_BYTES ? '' : readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

// The attribution line the call would publish, or undefined.
export const check = (call: Call): string | undefined => {
  if (call.command !== undefined) {
    if (!publishes(call.command)) return undefined

    const files = messageFiles(call.command).map(path => readText(resolve(call.cwd, path)))
    for (const text of [call.command, ...files]) {
      const line = findAttribution(text)
      if (line !== undefined) return line
    }

    return undefined
  }

  return isForgeWrite(call.tool) ? findAttribution(strings(call.args).join('\n')) : undefined
}

// What the agent reads as a deny.
export const denyFor = (agent: Agent, reason: string): unknown =>
  agent === 'antigravity'
    ? { decision: 'deny', reason }
    : {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: reason,
        },
      }

// Run as the hook, not when a test imports it.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const flag = process.argv.indexOf('--agent')
    const agent: Agent = process.argv[flag + 1] === 'antigravity' ? 'antigravity' : 'codex'
    const line = check(callOf(agent, JSON.parse(readFileSync(0, 'utf8'))))
    if (line !== undefined) {
      process.stdout.write(JSON.stringify(denyFor(agent, denial('no-attribution', line))))
    }
  } catch {
    // Unreadable input: let the call through.
  }
}
