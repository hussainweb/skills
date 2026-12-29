import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { THRESHOLD } from '../calls.ts'
import { callOf } from '../hook.ts'

const HOOK = fileURLToPath(new URL('../hook.ts', import.meta.url))
const PLUGIN = fileURLToPath(new URL('../../', import.meta.url))
const NAME = 'batch-interactive-calls'

// A runtime folder of the test's own, so nothing of the user's is touched.
const runtime = () => mkdtempSync(join(tmpdir(), `${NAME}-`))

const run = (dir: string, args: string[], input: unknown) =>
  spawnSync(process.execPath, ['--no-warnings', HOOK, ...args], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, XDG_RUNTIME_DIR: dir },
  })

const codex = (command: string, session = 's1') => ({
  session_id: session,
  hook_event_name: 'PostToolUse',
  tool_name: 'Bash',
  tool_input: { command },
  cwd: '/tmp',
})

const antigravity = (command: string, conversation = 'c1') => ({
  conversationId: conversation,
  hookEventName: 'PreToolUse',
  toolCall: { id: 't1', name: 'run_command', args: { CommandLine: command } },
  cwd: '/tmp',
})

test('both input shapes are read, and other tools carry no command', () => {
  assert.deepEqual(callOf('codex', codex('ssh box ls')), { session: 's1', command: 'ssh box ls' })
  assert.deepEqual(callOf('antigravity', antigravity('ssh box ls')), { session: 'c1', command: 'ssh box ls' })
  assert.equal(callOf('codex', { session_id: 's1', tool_name: 'apply_patch', tool_input: {} }).command, undefined)
  assert.equal(callOf('codex', { session_id: '../../etc/x', tool_name: 'Bash' }).session, '.._.._etc_x')
})

test('Codex: the reminder comes back as additional context at the threshold, once', () => {
  const dir = runtime()
  const outputs: string[] = []
  for (let call = 0; call < THRESHOLD + 1; call += 1) {
    const ran = run(dir, ['--agent', 'codex'], codex(`ssh box 'step ${call}'`))
    assert.equal(ran.status, 0)
    outputs.push(ran.stdout)
  }

  assert.deepEqual(
    outputs.map(output => output !== ''),
    [false, false, false, true, false],
  )
  const out = JSON.parse(outputs[THRESHOLD - 1] as string)
  assert.equal(out.hookSpecificOutput.hookEventName, 'PostToolUse')
  assert.match(out.hookSpecificOutput.additionalContext, /SSH to `box`/)
  assert.deepEqual(Object.keys(out), ['hookSpecificOutput'])
  assert.deepEqual(Object.keys(out.hookSpecificOutput), ['hookEventName', 'additionalContext'])
})

test('sessions are counted apart', () => {
  const dir = runtime()
  for (let call = 0; call < THRESHOLD - 1; call += 1) run(dir, ['--agent', 'codex'], codex('op read op://v/i/f', 'a'))

  assert.equal(run(dir, ['--agent', 'codex'], codex('op read op://v/i/f', 'b')).stdout, '')
  assert.notEqual(run(dir, ['--agent', 'codex'], codex('op read op://v/i/f', 'a')).stdout, '')
})

test('Antigravity: PreToolUse never answers, and the reminder waits for PreInvocation', () => {
  const dir = runtime()
  for (let call = 0; call < THRESHOLD; call += 1) {
    const ran = run(dir, ['--agent', 'antigravity'], antigravity('sudo nginx -t'))
    assert.equal(ran.status, 0)
    assert.equal(ran.stdout, '')
  }
  assert.deepEqual(readdirSync(join(dir, NAME, 'pending')), ['c1'])

  const other = run(dir, ['--agent', 'antigravity', '--inject'], { conversationId: 'c2', invocationNum: 1 })
  assert.equal(other.stdout, '')

  const injected = run(dir, ['--agent', 'antigravity', '--inject'], { conversationId: 'c1', invocationNum: 1 })
  const out = JSON.parse(injected.stdout)
  assert.deepEqual(Object.keys(out), ['injectSteps'])
  assert.match(out.injectSteps[0].systemMessage.systemMessage, /`sudo`/)

  const again = run(dir, ['--agent', 'antigravity', '--inject'], { conversationId: 'c1', invocationNum: 2 })
  assert.equal(again.stdout, '')
})

test('the Antigravity PreInvocation command starts Node only when a reminder waits', () => {
  const hooks = JSON.parse(readFileSync(join(PLUGIN, 'hooks.json'), 'utf8'))
  const command: string = hooks[NAME].PreInvocation[0].command
  const dir = runtime()
  const invoke = (conversation: string) =>
    spawnSync('sh', ['-c', command], {
      cwd: PLUGIN,
      input: JSON.stringify({ conversationId: conversation, invocationNum: 1 }),
      encoding: 'utf8',
      env: { ...process.env, XDG_RUNTIME_DIR: dir },
    })

  const idle = invoke('c1')
  assert.equal(idle.status, 0)
  assert.equal(idle.stdout, '')

  for (let call = 0; call < THRESHOLD; call += 1) run(dir, ['--agent', 'antigravity'], antigravity('ssh box ls'))
  assert.match(JSON.parse(invoke('c1').stdout).injectSteps[0].systemMessage.systemMessage, /SSH to `box`/)
  assert.equal(invoke('c1').stdout, '')
})

test('a command that authenticates with nothing writes no state', () => {
  const dir = runtime()
  for (const agent of ['codex', 'antigravity']) {
    const input = agent === 'codex' ? codex('ls -la') : antigravity('ls -la')
    assert.equal(run(dir, ['--agent', agent], input).stdout, '')
  }

  assert.equal(existsSync(join(dir, NAME)), false)
})

test('unreadable input and an unwritable folder say nothing and exit 0', () => {
  for (const args of [['--agent', 'codex'], ['--agent', 'antigravity'], ['--agent', 'antigravity', '--inject']]) {
    const garbled = run(runtime(), args, 'not json')
    assert.equal(garbled.status, 0)
    assert.equal(garbled.stdout, '')
  }
  const blocked = run('/proc/nonexistent', ['--agent', 'codex'], codex('ssh box ls'))
  assert.equal(blocked.status, 0)
  assert.equal(blocked.stdout, '')
})

test('state files are private to the user', () => {
  const dir = runtime()
  run(dir, ['--agent', 'codex'], codex('ssh box ls'))
  const file = join(dir, NAME, 'codex-s1.json')

  assert.equal(JSON.parse(readFileSync(file, 'utf8'))['ssh:box'].length, 1)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(statSync(join(dir, NAME)).mode & 0o777, 0o700)
})
