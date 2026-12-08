import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const TRAILER = 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>'
const FOOTER = '🤖 Generated with [Claude Code](https://claude.com/claude-code)'

// The engine beneath the plugin: it composes the default texts and runs
// every tool call it is handed.
const engine = (on: On, files: Record<string, string> = {}, head?: string) => {
  const ran: string[] = []

  // HEAD as `git log -1 --format=%ct%n%B` prints it: made just now.
  on('process.run', () => ({
    value: {
      exitCode: head === undefined ? 128 : 0,
      stdout: head === undefined ? '' : `${Math.floor(Date.now() / 1000)}\n${head}`,
      stderr: '',
    },
  }))

  on('attribution.text', (_$, e) => ({ text: e.text }))
  on('fs.read', (_$, e) => {
    const name = Object.keys(files).find(path => e.path.endsWith(path))
    if (name === undefined) throw new Error(`no such file: ${e.path}`)

    return { value: files[name] }
  })
  on('tool.call', (_$, e) => {
    ran.push('command' in e ? String(e.command) : e.tool)

    return { result: '' } as never
  })

  return ran
}

// A call the plugin stopped: denied outright, or ended as an error.
const stopped = (result: { deny?: string; isError?: boolean }) =>
  result.deny !== undefined || result.isError === true

test('the commit trailer and PR footer are composed empty', async ($, on) => {
  engine(on)

  expect(await $.attribution.text({ kind: 'commit', text: TRAILER })).toEqual({ text: '' })
  expect(await $.attribution.text({ kind: 'pr', text: FOOTER })).toEqual({ text: '' })
})

test('a commit with a Claude trailer in a heredoc does not run', async ($, on) => {
  const ran = engine(on)
  const command = `git commit -m "$(cat <<'MSG'\nfeat: add a thing\n\n${TRAILER}\nMSG\n)"`

  const result = await $.tool.call({ tool: 'Bash', command })

  expect(stopped(result)).toBe(true)
  expect(JSON.stringify(result)).toContain('Co-Authored-By: Claude')
  expect(ran).toEqual([])
})

test('a trailer opening a quoted -m or --trailer argument does not run', async ($, on) => {
  const ran = engine(on)
  const commands = [
    'git commit --allow-empty -m "test: x" -m "Co-Authored-By: Claude <noreply@anthropic.com>"',
    `git commit -m 'feat: x' -m '${TRAILER}'`,
    'git commit -m "feat: x" -m "Co-Authored-By: Claude"',
    'git commit -m "feat: x" --trailer "Co-authored-by: Claude <noreply@anthropic.com>"',
    'git commit -m "feat: x" --trailer=Co-authored-by=Codex',
  ]

  for (const command of commands) {
    expect(stopped(await $.tool.call({ tool: 'Bash', command }))).toBe(true)
  }
  expect(ran).toEqual([])

  const result = await $.tool.call({ tool: 'Bash', command: commands[0] })
  expect(JSON.stringify(result)).toContain('`Co-Authored-By: Claude <noreply@anthropic.com>`')
})

test('a human co-author in a quoted -m argument runs', async ($, on) => {
  const ran = engine(on)
  const command = 'git commit -m "fix: z" -m "Co-authored-by: Jane Doe <jane@example.com>"'

  expect(stopped(await $.tool.call({ tool: 'Bash', command }))).toBe(false)
  expect(ran).toEqual([command])
})

test('a PR whose body file carries the footer does not run', async ($, on) => {
  const ran = engine(on, { '/tmp/body.md': `## Summary\n\nStuff.\n\n${FOOTER}\n` })

  const result = await $.tool.call({
    tool: 'Bash',
    command: 'gh pr create --title "feat: x" --body-file /tmp/body.md',
  })

  expect(stopped(result)).toBe(true)
  expect(ran).toEqual([])
})

test('a git -F message file is read too', async ($, on) => {
  const ran = engine(on, { 'msg.txt': `fix: y\n\n${TRAILER}\n` })

  const result = await $.tool.call({ tool: 'Bash', command: 'git -C repo commit -F msg.txt' })

  expect(stopped(result)).toBe(true)
  expect(ran).toEqual([])
})

test('a clean commit, a human co-author and a grep for the trailer all run', async ($, on) => {
  const ran = engine(on)
  const commands = [
    'git commit -m "feat: add a thing"',
    'git commit -m "fix: z\n\nCo-authored-by: Jane Doe <jane@example.com>"',
    `grep -rn "${TRAILER}" .`,
    `git log --grep "Co-Authored-By: Claude"`,
  ]

  for (const command of commands) {
    const result = await $.tool.call({ tool: 'Bash', command })
    expect(stopped(result)).toBe(false)
  }
  expect(ran).toEqual(commands)
})

test('a GitHub MCP write with the footer is stopped, a read is not', async ($, on) => {
  const ran = engine(on)

  const created = await $.tool.call({
    tool: 'mcp__github__create_pull_request',
    title: 'feat: x',
    body: `Summary\n\n${FOOTER}`,
  })
  const read = await $.tool.call({ tool: 'mcp__github__get_pull_request', number: 1 })

  expect(stopped(created)).toBe(true)
  expect(stopped(read)).toBe(false)
  expect(ran).toEqual(['mcp__github__get_pull_request'])
})

test('other tools\' trailers and footers are stopped too', async ($, on) => {
  const ran = engine(on)
  const commands = [
    'git commit -m "feat: x\n\nCo-authored-by: Codex <noreply@openai.com>"',
    'git commit -m "feat: x\n\nCo-authored-by: Copilot <175728472+Copilot@users.noreply.github.com>"',
    'git commit -m "feat: x\n\nCo-authored-by: Cursor Agent <cursoragent@cursor.com>"',
    'gh pr create --body "Generated by Codex."',
    'glab mr create --description "Generated with [Gemini CLI](https://example.com)"',
    `rtk git commit -m "feat: x\n\n${TRAILER}"`,
  ]

  for (const command of commands) {
    expect(stopped(await $.tool.call({ tool: 'Bash', command }))).toBe(true)
  }
  expect(ran).toEqual([])
})

test('people and plain sentences that name a tool are left alone', async ($, on) => {
  const ran = engine(on)
  const commands = [
    'git commit -m "feat: search\n\nCreated with cursor-based pagination so lists stay fast."',
    'git commit -m "feat: gemini\n\nWritten using Gemini API streaming."',
    'git commit -m "fix: z\n\nCo-authored-by: Claude Monet <claude@example.com>"',
    'git commit -m "fix: z\n\nCo-authored-by: Jane Roe <jane@cursor.com>"',
    'git commit -m "feat: support Claude Code hooks"',
  ]

  for (const command of commands) {
    expect(stopped(await $.tool.call({ tool: 'Bash', command }))).toBe(false)
  }
  expect(ran).toEqual(commands)
})

test('attribution left in the commit just made is reported, not rewritten', async ($, on) => {
  const ran = engine(on, {}, `feat: x\n\n${TRAILER}\n`)

  const result = await $.tool.call({ tool: 'Bash', command: 'git commit --amend --no-edit' })

  expect(stopped(result)).toBe(false)
  expect(ran).toEqual(['git commit --amend --no-edit'])
  expect(JSON.stringify(result.context ?? [])).toContain('still carries AI attribution')
})

test('a clean commit just made gets no report', async ($, on) => {
  engine(on, {}, 'feat: x\n')

  const result = await $.tool.call({ tool: 'Bash', command: 'git commit -m "feat: x"' })

  expect(result.context ?? []).toEqual([])
})
