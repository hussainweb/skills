import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { check } from '../pre-tool-use.ts'

const HOOK = fileURLToPath(new URL('../pre-tool-use.ts', import.meta.url))
const CODEX_TRAILER = 'Co-authored-by: Codex <noreply@openai.com>'

const run = (input: unknown) =>
  spawnSync(process.execPath, ['--no-warnings', HOOK], { input: JSON.stringify(input), encoding: 'utf8' })

test('a Codex-attributed commit is denied with the reason', () => {
  const ran = run({
    tool_name: 'Bash',
    tool_input: { command: `git commit -m "feat: x\n\n${CODEX_TRAILER}"` },
    cwd: '/tmp',
  })

  assert.equal(ran.status, 0)
  const out = JSON.parse(ran.stdout)
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny')
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /Codex <noreply@openai.com>/)
})

test('a clean commit and unreadable input produce no output', () => {
  assert.equal(run({ tool_name: 'Bash', tool_input: { command: 'git commit -m "feat: x"' } }).stdout, '')
  const garbled = spawnSync(process.execPath, ['--no-warnings', HOOK], { input: 'not json', encoding: 'utf8' })
  assert.equal(garbled.status, 0)
  assert.equal(garbled.stdout, '')
})

test('a message file is read relative to the hook cwd', () => {
  const dir = mkdtempSync(join(tmpdir(), 'no-attribution-'))
  writeFileSync(join(dir, 'msg.txt'), `fix: y\n\n${CODEX_TRAILER}\n`)

  assert.equal(
    check({ tool_name: 'Bash', tool_input: { command: 'git commit -F msg.txt' }, cwd: dir }),
    CODEX_TRAILER,
  )
})

test('an argv-style command, rtk wrapper and GitLab MCP write are checked', () => {
  const footer = 'Generated with [Claude Code](https://claude.com/claude-code)'

  assert.ok(check({ tool_name: 'Bash', tool_input: { command: ['bash', '-lc', `gh pr create --body "${footer}"`] } }))
  assert.ok(check({ tool_name: 'Bash', tool_input: { command: `rtk git commit -m "x\n\n${CODEX_TRAILER}"` } }))
  assert.ok(check({ tool_name: 'mcp__gitlab__create_merge_request', tool_input: { description: footer } }))
  assert.equal(check({ tool_name: 'mcp__gitlab__get_merge_request', tool_input: { description: footer } }), undefined)
})
