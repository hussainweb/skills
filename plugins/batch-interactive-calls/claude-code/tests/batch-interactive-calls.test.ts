import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { THRESHOLD } from '../../core/calls'

// The engine beneath the plugin: it runs every shell command it is handed.
const engine = (on: On) => {
  const ran: string[] = []
  on('tool.call', (_$, e) => {
    ran.push('command' in e ? String(e.command) : e.tool)

    return { result: 'ok' } as never
  })

  return ran
}

const reminded = (result: unknown): boolean => JSON.stringify(result).includes('batch-interactive-calls:')

test('the reminder arrives with the command that reaches the threshold, once', async ($, on) => {
  const ran = engine(on)
  const results: boolean[] = []
  for (let call = 0; call < THRESHOLD + 2; call += 1) {
    results.push(reminded(await $.tool.call({ tool: 'Bash', command: `ssh grey-havens 'step ${call}'` })))
  }

  expect(results).toEqual([false, false, false, true, false, false])
  expect(ran.length).toBe(THRESHOLD + 2)
})

test('every command runs exactly as given', async ($, on) => {
  const ran = engine(on)
  const commands = Array.from({ length: THRESHOLD }, (_, call) => `sudo systemctl status app${call}`)
  for (const command of commands) {
    const result = await $.tool.call({ tool: 'Bash', command })
    expect(result.deny).toBe(undefined)
    expect(result.isError === true).toBe(false)
  }

  expect(ran).toEqual(commands)
})

test('the reminder names what was repeated', async ($, on) => {
  engine(on)
  let last: unknown
  for (let call = 0; call < THRESHOLD; call += 1) {
    last = await $.tool.call({ tool: 'Bash', command: 'curl -H "X-Token: $(op read op://v/i/f)" https://x/api' })
  }

  expect(JSON.stringify(last)).toContain('1Password CLI')
})

test('different hosts, and commands that authenticate with nothing, never add up', async ($, on) => {
  engine(on)
  const commands = ['ssh a ls', 'ssh b ls', 'ssh c ls', 'ssh d ls', 'ls', 'git status', 'npm test', 'echo ssh a']
  for (const command of commands) {
    expect(reminded(await $.tool.call({ tool: 'Bash', command }))).toBe(false)
  }
})

test('one script that does the work is not a run of one-liners', async ($, on) => {
  engine(on)
  const script = ["ssh box 'bash -s' <<'EOF'", ...Array.from({ length: 12 }, (_, n) => `sudo step-${n}`), 'EOF'].join('\n')

  for (let call = 0; call < THRESHOLD - 1; call += 1) {
    expect(reminded(await $.tool.call({ tool: 'Bash', command: script }))).toBe(false)
  }
})
