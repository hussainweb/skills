// Codex PreToolUse hook: the same check as the Claude Code mod, as a plain
// Node script (Node 22.18 or newer runs it through type stripping). It only
// ever denies; it never rewrites a command, a file or a post. Anything it
// cannot read lets the call through, so a bug here never stops a commit.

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
} from '../core/attribution.ts'

const MAX_BYTES = 256 * 1024

type HookInput = {
  tool_name?: unknown
  tool_input?: unknown
  cwd?: unknown
}

const readText = (path: string): string => {
  try {
    return statSync(path).size > MAX_BYTES ? '' : readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

// The shell command as one string; older Codex shells pass an argv.
const commandOf = (toolInput: unknown): string => {
  const command = (toolInput as { command?: unknown } | null)?.command

  return Array.isArray(command) ? command.join(' ') : typeof command === 'string' ? command : ''
}

// The attribution line the call would publish, or undefined.
export const check = (input: HookInput): string | undefined => {
  const tool = typeof input.tool_name === 'string' ? input.tool_name : ''

  if (tool === 'Bash') {
    const command = commandOf(input.tool_input)
    if (!publishes(command)) return undefined

    const cwd = typeof input.cwd === 'string' ? input.cwd : process.cwd()
    const texts = [command, ...messageFiles(command).map(path => readText(resolve(cwd, path)))]
    for (const text of texts) {
      const line = findAttribution(text)
      if (line !== undefined) return line
    }

    return undefined
  }

  return isForgeWrite(tool) ? findAttribution(strings(input.tool_input).join('\n')) : undefined
}

// Run as the hook, not when a test imports `check`.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const line = check(JSON.parse(readFileSync(0, 'utf8')) as HookInput)
    if (line !== undefined) {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: denial('no-attribution', line),
          },
        }),
      )
    }
  } catch {
    // Unreadable input: let the call through.
  }
}
