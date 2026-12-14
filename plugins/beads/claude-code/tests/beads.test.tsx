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
  // bd cannot start at all (not installed, timed out).
  isMissing?: boolean
  // bd memories and bd prime fail while the rest works.
  isMemoryBroken?: boolean
  // The repo keeps its beads on a central Dolt server, and whether it is up.
  // bd context reads only config files, so it answers either way.
  central?: { isDown?: boolean }
}

const CONTEXT_EMBEDDED = { backend: 'dolt', dolt_mode: 'embedded', database: 'stele' }
const CONTEXT_CENTRAL = {
  backend: 'dolt',
  dolt_mode: 'server',
  server_host: 'beads.example.net',
  server_port: 3307,
  database: 'stele',
}

const run = (exitCode: number, stdout: string) => ({
  value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

const engine = (on: On, world: World = {}) => {
  const calls: string[] = []
  const clock = mock.clock(on, { now: NOW })

  on('process.run', (_$, e) => {
    const args = e.argv.join(' ')
    calls.push(args)

    if (world.isMissing === true) throw new Error('bd: command not found')
    if (world.hasBeads !== true) return run(1, '')
    if (args.startsWith('bd context')) {
      return run(0, JSON.stringify(world.central === undefined ? CONTEXT_EMBEDDED : CONTEXT_CENTRAL))
    }
    if (args.startsWith('bd dolt pull')) return run(0, '')
    if (world.central?.isDown === true) return run(1, '')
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
  on('tool.call', () => ({ isError: false, text: '' }) as never)
  // What the mods beneath drew: model-bar's and git's rows, in a session.
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box key="band-rows" flexDirection="column">
        <Box key="band:10:model">
          <Text>model row</Text>
        </Box>
        <Box key="band:20:git">
          <Text>git row</Text>
        </Box>
      </Box>
    )
  })

  return { calls, clock }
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

test('shows the latest bead in progress, the ready count and what is due, under git', async ($, on) => {
  const { clock } = engine(on, { hasBeads: true })
  await completeTurn($, clock)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await mount($, surface)
    const root = (await ui.drawn()) as unknown as { children: { props?: { key?: string } }[] }

    expect(root.children.map(c => c.props?.key)).toEqual(['band:10:model', 'band:20:git', 'band:30:beads'])
    expect((await ui.find({ key: 'band:30:beads' }))?.text).toBe(BEADS_LINE)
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

test('outside a beads workspace the band is left to the others', async ($, on) => {
  const { clock } = engine(on)
  await completeTurn($, clock)

  const ui = await mount($)
  expect(await ui.find({ key: 'band:30:beads' })).toBeUndefined()
  expect(await ui.find({ key: 'band:20:git' })).toBeDefined()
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

test('a central repo says so at the end of the row', async ($, on) => {
  const { clock } = engine(on, { hasBeads: true, inProgress: [], central: {} })
  await completeTurn($, clock)

  const ui = await mount($)
  expect((await ui.find({ key: 'band:30:beads' }))?.text).toBe(
    '111 ready · 1 deferred due · 3 memories · prime ~3.3k tokens · central',
  )
  await ui.unmount()
})

test('when the central server is down the row says which one, in yellow', async ($, on) => {
  const { clock } = engine(on, { hasBeads: true, central: { isDown: true } })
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

test('session start pulls an embedded database', async ($, on) => {
  const { calls, clock } = engine(on, { hasBeads: true })
  await startSession($, clock)

  expect(calls).toContain('bd dolt pull --quiet')
})

test('session start does not pull on a central server', async ($, on) => {
  const { calls, clock } = engine(on, { hasBeads: true, central: {} })
  await startSession($, clock)

  expect(calls.some(c => c.startsWith('bd dolt pull'))).toBe(false)
  expect(calls).toContain('bd list --status in_progress --brief --json')
})
