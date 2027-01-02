import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

const NOW = Date.parse('2026-10-03T12:00:00Z')

const IN_PROGRESS = [
  { id: 'stele-old', title: 'Older work', updated_at: '2026-09-01T00:00:00Z' },
  {
    id: 'stele-zyi',
    title: 'Ask activity page: give the usage panel a typographic hierarchy',
    updated_at: '2026-10-02T00:00:00Z',
  },
]

const DEFERRED = [
  { id: 'stele-a', title: 'a', defer_until: '2026-10-01T04:00:00Z' },
  { id: 'stele-b', title: 'b', defer_until: '2026-10-17T04:00:00Z' },
]

// `bd memories --json` keys memories by name and adds metadata keys such as
// schema_version alongside them; those must not be counted.
const MEMORIES = {
  'conventions-a': 'one',
  'conventions-b': 'two',
  schema_version: 1,
  'host-split': 'three',
}

// 13,186 characters, about 3.3k tokens.
const PRIME = 'x'.repeat(13_186)

const BEADS_LINE =
  '◆ stele-zyi Ask activity page: give the usage panel… (+1) · 111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens'

type World = {
  hasBeads?: boolean
  inProgress?: unknown[]
  // A turn is under way when the session starts, as on a plugin reload.
  isBusy?: boolean
  // bd cannot start at all (not installed, timed out).
  isMissing?: boolean
  // bd memories and bd prime fail while the rest works.
  isMemoryBroken?: boolean
  // What bin/bd-sync-report prints, for `sync` and for `status`. Absent, the
  // script reports a workspace with no Dolt remote.
  report?: { sync?: string; status?: string }
  // The repo keeps its beads on a Dolt server, and whether it is up.
  // bd context reads only config files, so it answers either way.
  server?: { isDown?: boolean }
}

const CONTEXT_EMBEDDED = { backend: 'dolt', dolt_mode: 'embedded', database: 'stele' }
const CONTEXT_SERVER = {
  backend: 'dolt',
  dolt_mode: 'server',
  server_host: 'beads.example.net',
  server_port: 3307,
  database: 'stele',
}

const run = (exitCode: number, stdout: string) => ({
  value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

const NO_REMOTE = 'state: skipped\nnote: no Dolt remote yet; the first bd dolt push sets one up\n'
const LEVEL = 'state: ok\nahead: 0\nbehind: 0\n'

const engine = (on: On, world: World = {}) => {
  const calls: string[] = []
  const toasts: string[] = []
  const logs: string[] = []
  const clock = mock.clock(on, { now: NOW })

  on('process.run', (_$, e) => {
    const args = e.argv.join(' ')
    calls.push(args)

    if (world.isMissing === true) throw new Error('bd: command not found')
    if (e.argv[0]?.endsWith('/bin/bd-sync-report')) {
      const mode = e.argv[1] === 'status' ? 'status' : 'sync'

      return run(0, world.report?.[mode] ?? NO_REMOTE)
    }
    if (world.hasBeads !== true) return run(1, '')
    if (args.startsWith('bd context')) {
      return run(0, JSON.stringify(world.server === undefined ? CONTEXT_EMBEDDED : CONTEXT_SERVER))
    }
    if (world.server?.isDown === true) return run(1, '')
    if (args.startsWith('bd memories')) {
      return world.isMemoryBroken === true ? run(1, '{"error":"x"}') : run(0, JSON.stringify(MEMORIES))
    }
    if (args.startsWith('bd prime')) return world.isMemoryBroken === true ? run(1, '') : run(0, PRIME)
    if (args.includes('in_progress')) return run(0, JSON.stringify(world.inProgress ?? IN_PROGRESS))
    if (args.includes('ready')) {
      return run(0, JSON.stringify(Array.from({ length: 111 }, (_, i) => ({ id: `r${i}`, title: '' }))))
    }

    return run(0, JSON.stringify(DEFERRED))
  })
  on('turn.complete', () => ({ text: '' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.info', () => ({ value: { state: { status: world.isBusy === true ? 'busy' : 'idle' } } }) as never)
  on('ui.toast', (_$, e) => {
    toasts.push(String((e as { text?: string }).text))

    return { value: undefined }
  })
  on('ui.log', (_$, e) => {
    logs.push(String((e as { text?: string }).text))

    return { value: undefined }
  })
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false } }) as never)
  // The engine draws nothing of its own in a plugin's row, and stacks the
  // band's rows in the order AbovePromptList hands down.
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
    const { Box } = $.ui.resolve(e)

    return <Box key="nothing" />
  })
  on('ui.render', { component: 'AbovePromptList', plugin: '*' }, ($, e) => {
    const { Box } = $.ui.resolve(e)

    return <Box flexDirection="column">{e.props.rows.map(r => r.tree)}</Box>
  })

  return { calls, toasts, logs, clock }
}

// bd runs unawaited, so let it settle before looking.
const completeTurn = async ($: Engine, clock: { settle: () => Promise<void> }, agentId?: string) => {
  await $.turn.complete({ answer: '', durationMs: 1, reason: 'answer', isAborted: false, turnId: 't', agentId })
  await clock.settle()
}

const BAND = {
  hasSurvey: false,
  isWorking: false,
  maxRows: 10,
  bodyColumns: 200,
  scroll: { bodyRows: 10, offset: 0 },
  view: {},
  title: '',
}

const mount = ($: Engine, surface: 'terminal' | 'desktop' = 'terminal') =>
  $.ui.mount({ plugin: 'beads', surface, component: 'AbovePrompt', props: BAND as never })

test('shows the latest bead in progress, the ready count and what is due', async ($, on) => {
  const { clock } = engine(on, { hasBeads: true })
  await completeTurn($, clock)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await mount($, surface)
    expect((await ui.find({ key: 'band:30:beads' }))?.text).toBe(BEADS_LINE)
    await ui.unmount()
  }
})

// Another plugin's row, as the band hands it down.
const bandRow = (plugin: string, key: string) =>
  ({ plugin, tree: { type: 'Box', props: { key }, children: [] } }) as never

test('the band orders its rows by rank, whatever order they arrive in', async ($, on) => {
  engine(on, { hasBeads: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({
      plugin: 'beads',
      surface,
      component: 'AbovePromptList',
      props: {
        ...BAND,
        isCollapsed: false,
        rows: [
          bandRow('other', 'unranked'),
          bandRow('beads', 'band:30:beads'),
          bandRow('model-bar', 'band:10:model'),
          bandRow('git', 'band:20:git'),
        ],
      } as never,
    })
    const root = (await ui.drawn()) as unknown as { children: { props?: { key?: string } }[] }

    expect(root.children.map(c => c.props?.key)).toEqual([
      'band:10:model',
      'band:20:git',
      'band:30:beads',
      'unranked',
    ])
    await ui.unmount()
  }
})

test('the bead id is cyan and what is due is yellow', async ($, on) => {
  const { clock } = engine(on, { hasBeads: true })
  await completeTurn($, clock)

  const ui = await mount($)
  expect((await ui.find({ type: 'Text', text: /^◆ stele-zyi$/ }))?.props.color).toBe('cyan')
  expect((await ui.find({ type: 'Text', text: /^ · 1 deferred due$/ }))?.props.color).toBe('yellow')
  await ui.unmount()
})

test('with nothing in progress the row shows the counts alone', async ($, on) => {
  const { clock } = engine(on, { hasBeads: true, inProgress: [] })
  await completeTurn($, clock)

  const ui = await mount($)
  expect((await ui.find({ key: 'band:30:beads' }))?.text).toBe(
    '111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens',
  )
  await ui.unmount()
})

test('when bd cannot report memories or prime the row leaves them out', async ($, on) => {
  const { clock } = engine(on, { hasBeads: true, inProgress: [], isMemoryBroken: true })
  await completeTurn($, clock)

  const ui = await mount($)
  expect((await ui.find({ key: 'band:30:beads' }))?.text).toBe('111 ready · 1 deferred due')
  await ui.unmount()
})

test('outside a beads workspace there is no row', async ($, on) => {
  const { clock } = engine(on)
  await completeTurn($, clock)

  const ui = await mount($)
  expect(await ui.find({ key: 'band:30:beads' })).toBeUndefined()
  await ui.unmount()
})

test('without bd installed nothing fails', async ($, on) => {
  const { clock } = engine(on, { isMissing: true })
  await completeTurn($, clock)

  const ui = await mount($)
  expect(await ui.find({ key: 'band:30:beads' })).toBeUndefined()
  await ui.unmount()
})

test('a subagent finishing does not query beads', async ($, on) => {
  const { calls, clock } = engine(on, { hasBeads: true })
  await completeTurn($, clock, 'agent-1')

  expect(calls).toEqual([])
})

test('a server-mode repo says so at the end of the row', async ($, on) => {
  const { clock } = engine(on, { hasBeads: true, inProgress: [], server: {} })
  await completeTurn($, clock)

  const ui = await mount($)
  expect((await ui.find({ key: 'band:30:beads' }))?.text).toBe(
    '111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens · server',
  )
  await ui.unmount()
})

test('when the Dolt server is down the row says which one, in yellow', async ($, on) => {
  const { clock } = engine(on, { hasBeads: true, server: { isDown: true } })
  await completeTurn($, clock)

  const ui = await mount($)
  const row = await ui.find({ type: 'Text', text: 'beads server beads.example.net:3307 unreachable' })
  expect(row?.props.color).toBe('yellow')
  await ui.unmount()
})

const startSession = async ($: Engine, clock: { settle: () => Promise<void> }) => {
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await clock.settle()
}

const SCRIPT = '/bin/bd-sync-report'

const scriptCalls = (calls: string[]) =>
  calls.filter(c => c.includes(SCRIPT)).map(c => c.slice(c.indexOf(SCRIPT) + SCRIPT.length + 1))

const rowText = async ($: Engine) => {
  const ui = await mount($)
  const text = (await ui.find({ key: 'band:30:beads' }))?.text
  await ui.unmount()

  return text
}

const bash = ($: Engine, command: string) => $.tool.call({ tool: 'Bash', command } as never)

const endSession = ($: Engine, reason: string) => $.session.end({ reason, sessionId: 's' } as never)

test('session start syncs, and a level clone says so at the end of the row', async ($, on) => {
  const { calls, toasts, clock } = engine(on, { hasBeads: true, inProgress: [], report: { sync: LEVEL } })
  await startSession($, clock)

  expect(scriptCalls(calls)).toEqual(['sync'])
  expect(calls.some(c => c.startsWith('bd dolt pull'))).toBe(false)
  expect(await rowText($)).toBe('111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens · ✓ synced')
  // Nothing moved, so nothing is said beyond the row.
  expect(toasts).toEqual([])
})

test('a sync that moved beads names them in the transcript', async ($, on) => {
  const sync = `${LEVEL}in: + stele-aaa: Came from the laptop\nin: ~ stele-bbb (status: open -> closed)\nout: + stele-ccc: Made here\n`
  const { toasts, logs, clock } = engine(on, { hasBeads: true, report: { sync } })
  await startSession($, clock)

  expect(toasts).toEqual(['Beads sync: 2 in, 1 out'])
  expect(logs).toEqual([
    [
      'Beads sync: 2 in, 1 out',
      '  in   + stele-aaa: Came from the laptop',
      '  in   ~ stele-bbb (status: open -> closed)',
      '  out  + stele-ccc: Made here',
    ].join('\n'),
  ])
})

test('the row shows how far ahead and behind the clone is, in yellow when it lacks something', async ($, on) => {
  const { clock } = engine(on, { hasBeads: true, inProgress: [], report: { sync: 'state: ok\nahead: 2\nbehind: 1\n' } })
  await startSession($, clock)

  const ui = await mount($)
  expect((await ui.find({ type: 'Text', text: /^ · ↑2 ↓1$/ }))?.props.color).toBe('yellow')
  await ui.unmount()
})

test('offline, the row says so and keeps what waits to be sent', async ($, on) => {
  const sync = 'state: offline\nahead: 3\nbehind: 0\nnote: the remote could not be reached\n'
  const { toasts, clock } = engine(on, { hasBeads: true, inProgress: [], report: { sync } })
  await startSession($, clock)

  expect(await rowText($)).toBe('111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens · offline ↑3')
  expect(toasts).toEqual([])
})

test('a sync halted on a merge conflict is said aloud and marked in yellow', async ($, on) => {
  const sync = 'state: conflict\nahead: 1\nbehind: 2\nnote: bd sync halted on a merge conflict in issues\n'
  const { toasts, clock } = engine(on, { hasBeads: true, inProgress: [], report: { sync } })
  await startSession($, clock)

  expect(toasts).toEqual(['Beads sync halted on a merge conflict; nothing was pushed'])

  const ui = await mount($)
  expect((await ui.find({ type: 'Text', text: /^ · sync conflict$/ }))?.props.color).toBe('yellow')
  await ui.unmount()
})

test('a conflict stays on the row through a later check, until the two sides are level', async ($, on) => {
  const report = { sync: 'state: conflict\nahead: 1\nbehind: 2\n', status: 'state: ok\nahead: 2\nbehind: 3\n' }
  const { clock } = engine(on, { hasBeads: true, inProgress: [], report })
  await startSession($, clock)
  await clock.advance(5 * 60_000)
  await completeTurn($, clock)

  expect(await rowText($)).toBe('111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens · sync conflict')

  report.status = LEVEL
  await clock.advance(5 * 60_000)
  await completeTurn($, clock)

  expect(await rowText($)).toBe('111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens · ✓ synced')
})

test('with no Dolt remote the row says nothing about one', async ($, on) => {
  const { clock } = engine(on, { hasBeads: true, inProgress: [] })
  await startSession($, clock)

  expect(await rowText($)).toBe('111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens')
})

test('a session that starts in the middle of a turn does not sync', async ($, on) => {
  const { calls, clock } = engine(on, { hasBeads: true, isBusy: true, report: { sync: LEVEL } })
  await startSession($, clock)

  expect(scriptCalls(calls)).toEqual([])
  expect(calls).toContain('bd list --status in_progress --brief --json')
})

test('a bd write moves the row ahead without asking the remote', async ($, on) => {
  const { calls, clock } = engine(on, { hasBeads: true, inProgress: [], report: { sync: LEVEL } })
  await startSession($, clock)
  await bash($, 'bd create "One" && bd comment stele-zyi "Two"')
  await bash($, 'bd show stele-zyi')
  await clock.settle()

  expect(await rowText($)).toBe('111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens · ↑2')
  expect(scriptCalls(calls)).toEqual(['sync'])
})

test('every command that writes moves the row ahead, and the ones that only read do not', async ($, on) => {
  const { clock } = engine(on, { hasBeads: true, inProgress: [], report: { sync: LEVEL } })
  await startSession($, clock)
  await bash($, 'bd supersede stele-a --with stele-b && bd set-state stele-a phase=review; bd rename stele-a stele-c')
  await bash($, 'bd comments add stele-a "Two" && bd dep add stele-a stele-b')
  await bash($, 'bd dep list stele-a; bd dep tree stele-a | head; bd label list; bd comments stele-a; bd todo')
  await bash($, 'bd update --help && bd create -h')
  await clock.settle()

  expect(await rowText($)).toBe('111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens · ↑5')
})

test('the remote is asked again only after five minutes, and never by a subagent', async ($, on) => {
  const report = { sync: LEVEL, status: 'state: ok\nahead: 0\nbehind: 4\n' }
  const { calls, clock } = engine(on, { hasBeads: true, inProgress: [], report })
  await startSession($, clock)
  await completeTurn($, clock)
  await clock.advance(4 * 60_000)
  await completeTurn($, clock)

  expect(scriptCalls(calls)).toEqual(['sync'])

  await clock.advance(60_000)
  await completeTurn($, clock, 'agent-1')

  expect(scriptCalls(calls)).toEqual(['sync'])

  await completeTurn($, clock)

  expect(scriptCalls(calls)).toEqual(['sync', 'status'])
  expect(await rowText($)).toBe('111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens · ↓4')
})

test('after the session runs bd sync itself the remote is asked at the end of the turn', async ($, on) => {
  const report = { sync: 'state: ok\nahead: 2\nbehind: 0\n', status: LEVEL }
  const { calls, clock } = engine(on, { hasBeads: true, inProgress: [], report })
  await startSession($, clock)
  await bash($, 'bd sync')
  await completeTurn($, clock)

  expect(scriptCalls(calls)).toEqual(['sync', 'status'])
  expect(await rowText($)).toBe('111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens · ✓ synced')
})

test('leaving with unsent writes starts a sync in the background', async ($, on) => {
  const { calls, clock } = engine(on, { hasBeads: true, report: { sync: LEVEL } })
  await startSession($, clock)
  await bash($, 'bd close stele-zyi --reason done')
  await endSession($, 'prompt_input_exit')

  expect(scriptCalls(calls)).toEqual(['sync', 'sync --detach'])
})

test('writes are sent at exit even when the remote could not be read at the start', async ($, on) => {
  const report = { sync: 'state: busy\nnote: another sync is running\n' }
  const { calls, clock } = engine(on, { hasBeads: true, inProgress: [], report })
  await startSession($, clock)
  await bash($, 'bd create "One"')

  expect(await rowText($)).toBe('111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens')

  await endSession($, 'prompt_input_exit')

  expect(scriptCalls(calls)).toEqual(['sync', 'sync --detach'])
})

test('a check that got no answer keeps the row and is tried again after a minute', async ($, on) => {
  const report = { sync: 'state: ok\nahead: 2\nbehind: 0\n', status: 'state: unknown\nnote: no answer\n' }
  const { calls, clock } = engine(on, { hasBeads: true, inProgress: [], report })
  await startSession($, clock)
  await clock.advance(5 * 60_000)
  await completeTurn($, clock)

  expect(await rowText($)).toBe('111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens · ↑2')

  await clock.advance(30_000)
  await completeTurn($, clock)

  expect(scriptCalls(calls)).toEqual(['sync', 'status'])

  await clock.advance(30_000)
  await completeTurn($, clock)

  expect(scriptCalls(calls)).toEqual(['sync', 'status', 'status'])
})

test('leaving with nothing to send, /clear and a resume start no sync', async ($, on) => {
  const { calls, clock } = engine(on, { hasBeads: true, report: { sync: LEVEL } })
  await startSession($, clock)
  await endSession($, 'prompt_input_exit')
  await bash($, 'bd close stele-zyi --reason done')
  await endSession($, 'clear')
  await endSession($, 'resume')

  expect(scriptCalls(calls)).toEqual(['sync'])
})

test('session start on a Dolt server leaves the syncing to the script, which skips it', async ($, on) => {
  const report = { sync: 'state: skipped\nnote: beads are on a Dolt server; there is nothing to sync\n' }
  const { calls, clock } = engine(on, { hasBeads: true, inProgress: [], server: {}, report })
  await startSession($, clock)

  expect(calls).toContain('bd list --status in_progress --brief --json')
  expect(await rowText($)).toBe('111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens · server')
})
