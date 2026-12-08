import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { callOf, check } from '../hook.ts'

const HOOK = fileURLToPath(new URL('../hook.ts', import.meta.url))
const CODEX_TRAILER = 'Co-authored-by: Codex <noreply@openai.com>'
const FOOTER = 'Generated with [Claude Code](https://claude.com/claude-code)'

const run = (agent: string, input: unknown) =>
  spawnSync(process.execPath, ['--no-warnings', HOOK, '--agent', agent], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
  })

const commit = `git commit -m "feat: x\n\n${CODEX_TRAILER}"`

test('Codex: an attributed commit is denied with the reason', () => {
  const ran = run('codex', { tool_name: 'Bash', tool_input: { command: commit }, cwd: '/tmp' })

  assert.equal(ran.status, 0)
  const out = JSON.parse(ran.stdout)
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny')
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /Codex <noreply@openai.com>/)
})

test('Antigravity: an attributed commit is denied with the reason', () => {
  const ran = run('antigravity', {
    toolCall: { id: 't1', name: 'run_command', args: { CommandLine: commit } },
    cwd: '/tmp',
  })

  assert.equal(ran.status, 0)
  const out = JSON.parse(ran.stdout)
  assert.equal(out.decision, 'deny')
  assert.match(out.reason, /Codex <noreply@openai.com>/)
})

test('a clean commit and unreadable input produce no output, for both agents', () => {
  assert.equal(run('codex', { tool_name: 'Bash', tool_input: { command: 'git commit -m "feat: x"' } }).stdout, '')
  assert.equal(
    run('antigravity', { toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m "feat: x"' } } })
      .stdout,
    '',
  )
  for (const agent of ['codex', 'antigravity']) {
    const garbled = run(agent, 'not json')
    assert.equal(garbled.status, 0)
    assert.equal(garbled.stdout, '')
  }
})

test('a message file is read relative to the agent cwd', () => {
  const dir = mkdtempSync(join(tmpdir(), 'no-attribution-'))
  writeFileSync(join(dir, 'msg.txt'), `fix: y\n\n${CODEX_TRAILER}\n`)

  assert.equal(
    check(callOf('codex', { tool_name: 'Bash', tool_input: { command: 'git commit -F msg.txt' }, cwd: dir })),
    CODEX_TRAILER,
  )
  assert.equal(
    check(
      callOf('antigravity', {
        toolCall: { name: 'run_command', args: { CommandLine: 'git commit -F msg.txt' } },
        cwd: dir,
      }),
    ),
    CODEX_TRAILER,
  )
})

test('an argv-style command, rtk wrapper and GitLab MCP write are checked', () => {
  const codex = (tool_name: string, tool_input: unknown) => check(callOf('codex', { tool_name, tool_input }))

  assert.ok(codex('Bash', { command: ['bash', '-lc', `gh pr create --body "${FOOTER}"`] }))
  assert.ok(codex('Bash', { command: `rtk git commit -m "x\n\n${CODEX_TRAILER}"` }))
  assert.ok(codex('mcp__gitlab__create_merge_request', { description: FOOTER }))
  assert.equal(codex('mcp__gitlab__get_merge_request', { description: FOOTER }), undefined)
})
