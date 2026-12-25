// The PreToolUse hook for agents that run hooks as commands: the same guard
// as the Claude Code mod, as a plain Node script (Node 22.18 or newer runs it
// through type stripping). `--agent codex` or `--agent antigravity` picks the
// input and output shape. It only ever denies a `drush` call on a site whose
// Drush runs through `dr`. Anything it cannot read lets the call through.

import { readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { callsDrush, drushDenial, runsThroughDr, siteOf } from './site.ts'
import type { Site } from './site.ts'

// composer.lock of a large site is a few megabytes at most.
const MAX_BYTES = 16 * 1024 * 1024

export type Agent = 'codex' | 'antigravity'

export type Call = { command?: string; cwd: string }

const text = (value: unknown): string =>
  Array.isArray(value) ? value.join(' ') : typeof value === 'string' ? value : ''

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}

// Codex: `{ tool_name, tool_input: { command }, cwd }`, the shell named
// `Bash`. Antigravity: `{ toolCall: { name, args: { CommandLine } }, cwd }`,
// the shell named `run_command`.
export const callOf = (agent: Agent, input: unknown): Call => {
  const raw = record(input)
  const cwd = typeof raw.cwd === 'string' ? raw.cwd : process.cwd()

  if (agent === 'antigravity') {
    const call = record(raw.toolCall)

    return {
      command: text(call.name) === 'run_command' ? text(record(call.args).CommandLine) : undefined,
      cwd,
    }
  }

  return {
    command: text(raw.tool_name) === 'Bash' ? text(record(raw.tool_input).command) : undefined,
    cwd,
  }
}

export const siteAt = (cwd: string): Site | undefined => {
  try {
    const path = join(cwd, 'composer.lock')

    return statSync(path).size > MAX_BYTES ? undefined : siteOf(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
}

// The reason to deny the call, or undefined to let it run.
export const check = (call: Call): string | undefined => {
  if (call.command === undefined || !callsDrush(call.command)) return undefined

  const site = siteAt(call.cwd)

  return site !== undefined && runsThroughDr(site) ? drushDenial('drupal', site) : undefined
}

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
    const reason = check(callOf(agent, JSON.parse(readFileSync(0, 'utf8'))))
    if (reason !== undefined) process.stdout.write(JSON.stringify(denyFor(agent, reason)))
  } catch {
    // Unreadable input: let the call through.
  }
}
