import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { CHECKPOINT_PROMPT, COMPACT_INSTRUCTIONS } from '../beads'

const PRIME = '# Beads workflow context\n\nstele-zyi in progress'

const SUMMARY = { role: 'user', text: 'The conversation so far.', toolUses: [] } as const

type World = {
  hasBeads?: boolean
  // Tokens in the window, out of 200k; the auto-compact point sits at 160k.
  tokens?: number
  isAutoCompactOff?: boolean
}

const run = (exitCode: number, stdout: string) => ({
  value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

const engine = (on: On, world: World = {}) => {
  const prompts: { text: string; context?: readonly string[] }[] = []
  // A compaction the plugin itself asks for arrives as the call's arguments,
  // with no trigger.
  const compactions: { trigger?: string; instructions?: string }[] = []
  const toasts: string[] = []
  const clock = mock.clock(on, { now: Date.parse('2026-12-21T12:00:00Z') })

  on('process.run', (_$, e) => {
    const args = e.argv.join(' ')

    if (world.hasBeads !== true) return run(1, '')
    if (args.startsWith('bd context')) return run(0, '{"dolt_mode":"embedded"}')
    if (args.startsWith('bd memories')) return run(0, '{}')
    if (args === 'bd prime') return run(0, PRIME)

    return run(0, '[]')
  })
  on('session.usage', (_$, e) => {
    const tokens = world.tokens ?? 20_000

    return {
      value: {
      startedAt: 0,
      rateLimits: [],
      context: {
        tokens,
        window: 200_000,
        percent: Math.round((tokens / 200_000) * 100),
        ...(e.breakdown === undefined
          ? {}
          : {
              breakdown: {
                totalTokens: tokens,
                isAutoCompactEnabled: world.isAutoCompactOff !== true,
                autoCompactThreshold: 160_000,
              },
            }),
      },
      },
    } as never
  })
  on('session.info', () => ({ value: { state: { status: 'idle' } } }) as never)
  on('ui.toast', (_$, e) => {
    toasts.push(String((e as { text?: string }).text))

    return { value: undefined }
  })
  on('prompt.submit', (_$, e) => {
    prompts.push({ text: e.text, context: e.context })

    return { text: e.text, context: e.context, origin: e.origin }
  })
  on('session.compact', (_$, e) => {
    compactions.push({ trigger: e.trigger, instructions: e.instructions })

    return { messages: [SUMMARY] }
  })
  on('turn.complete', () => ({ text: '' }))
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false } }) as never)

  return { prompts, compactions, toasts, clock }
}

type Clock = { settle: () => Promise<void>; advance: (ms: number) => Promise<void> }

const MINUTE = 60_000

const completeTurn = async ($: Engine, clock: Clock, reason: 'answer' | 'aborted' = 'answer') => {
  await $.turn.complete({ answer: '', durationMs: 1, reason, isAborted: reason === 'aborted', turnId: 't' })
  await clock.settle()
}

// A first, quiet turn, so the plugin has seen the beads workspace.
const warmUp = async ($: Engine, clock: Clock, world: World) => {
  const tokens = world.tokens
  world.tokens = 20_000
  await completeTurn($, clock)
  world.tokens = tokens
}

const typedCompact = async ($: Engine, clock: Clock, instructions?: string) => {
  const result = await $.session.compact({ trigger: 'manual', messages: [SUMMARY], instructions } as never)
  await clock.settle()

  return result
}

const typed = ($: Engine, text: string) =>
  $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } } as never)

const bash = ($: Engine, command: string) => $.tool.call({ tool: 'Bash', command } as never)

const checkpointPrompts = (prompts: { text: string }[]) => prompts.filter(p => p.text === CHECKPOINT_PROMPT)

test('near the auto-compact point the checkpoint runs, and the plugin compacts nothing', async ($, on) => {
  const world: World = { hasBeads: true, tokens: 140_000 }
  const { prompts, compactions, toasts, clock } = engine(on, world)
  await warmUp($, clock, world)
  await completeTurn($, clock)

  expect(checkpointPrompts(prompts)).toHaveLength(1)
  expect(toasts.some(t => t.startsWith('Beads checkpoint:'))).toBe(true)

  // Its own turn ends; it does not start a compaction, nor run again.
  await completeTurn($, clock)
  await completeTurn($, clock)
  expect(compactions).toEqual([])
  expect(checkpointPrompts(prompts)).toHaveLength(1)
})

test('below the checkpoint point nothing runs', async ($, on) => {
  const world: World = { hasBeads: true, tokens: 120_000 }
  const { prompts, clock } = engine(on, world)
  await warmUp($, clock, world)
  await completeTurn($, clock)

  expect(prompts).toEqual([])
})

test('the checkpoint point follows the setting', { options: { checkpointAt: 70 } }, async ($, on) => {
  const world: World = { hasBeads: true, tokens: 120_000 }
  const { prompts, clock } = engine(on, world)
  await warmUp($, clock, world)
  await completeTurn($, clock)

  expect(checkpointPrompts(prompts)).toHaveLength(1)
})

test('with auto-compact off nothing runs ahead of it', async ($, on) => {
  const world: World = { hasBeads: true, tokens: 190_000, isAutoCompactOff: true }
  const { prompts, clock } = engine(on, world)
  await warmUp($, clock, world)
  await completeTurn($, clock)

  expect(prompts).toEqual([])
})

test('a typed /compact waits for the checkpoint, then goes on with its own instructions', async ($, on) => {
  const world: World = { hasBeads: true }
  const { prompts, compactions, toasts, clock } = engine(on, world)
  await warmUp($, clock, world)

  const held = await typedCompact($, clock, 'focus on the form handler')
  expect(held.skip).toMatch(/^Beads checkpoint first/)
  expect(compactions).toEqual([])
  expect(checkpointPrompts(prompts)).toHaveLength(1)

  // The checkpoint's turn writes three times, then ends.
  await bash($, 'bd comment stele-zyi "resume note"')
  await bash($, 'bd create "Cache roles" -t task && bd comment stele-1 "x"')
  await completeTurn($, clock)

  expect(toasts).toContain('Beads checkpoint: 3 bd writes; compacting')
  expect(compactions).toEqual([
    { trigger: undefined, instructions: `focus on the form handler\n\n${COMPACT_INSTRUCTIONS}` },
  ])

  // That compaction starts a new cycle: bd prime rides the next prompt.
  await typed($, 'carry on')
  expect(prompts.at(-1)?.context).toEqual([PRIME])
})

test('an interrupted checkpoint drops the held /compact, and the next one goes through', async ($, on) => {
  const world: World = { hasBeads: true }
  const { compactions, toasts, clock } = engine(on, world)
  await warmUp($, clock, world)

  await typedCompact($, clock)
  await completeTurn($, clock, 'aborted')

  expect(compactions).toEqual([])
  expect(toasts).toContain('Beads checkpoint stopped; run /compact again')

  const result = await typedCompact($, clock)
  expect(result.skip).toBeUndefined()
  expect(compactions).toEqual([{ trigger: 'manual', instructions: COMPACT_INSTRUCTIONS }])
})

test('an auto-compaction at the auto-compact point is never held, keeps bead IDs and brings bd prime back', async ($, on) => {
  const world: World = { hasBeads: true }
  const { prompts, compactions, clock } = engine(on, world)
  await warmUp($, clock, world)

  const result = await $.session.compact({ trigger: 'auto', messages: [SUMMARY] } as never)
  await clock.settle()

  expect(result.skip).toBeUndefined()
  expect(checkpointPrompts(prompts)).toHaveLength(0)
  expect(compactions).toEqual([{ trigger: 'auto', instructions: COMPACT_INSTRUCTIONS }])

  await typed($, 'carry on')
  await typed($, 'and then')
  expect(prompts.map(p => p.context)).toEqual([[PRIME], undefined])
})

const autoCompact = async ($: Engine, clock: Clock) => {
  const result = await $.session.compact({ trigger: 'auto', messages: [SUMMARY] } as never)
  await clock.settle()

  return result
}

test('an idle compaction waits for the checkpoint, and its retry goes through', async ($, on) => {
  const world: World = { hasBeads: true }
  const { prompts, compactions, toasts, clock } = engine(on, world)
  await warmUp($, clock, world)

  // Claude Code compacts an idle session about 54 minutes in.
  await clock.advance(54 * MINUTE)
  const held = await autoCompact($, clock)
  expect(held.skip).toMatch(/idle compaction runs again later$/)
  expect(compactions).toEqual([])
  expect(checkpointPrompts(prompts)).toHaveLength(1)

  // The plugin does not compact once the checkpoint ends.
  await bash($, 'bd comment stele-zyi "resume note"')
  await completeTurn($, clock)
  expect(toasts).toContain('Beads checkpoint: 1 bd write')
  expect(compactions).toEqual([])

  // Idle compaction comes back once the session is idle as long again.
  await clock.advance(54 * MINUTE)
  const result = await autoCompact($, clock)
  expect(result.skip).toBeUndefined()
  expect(checkpointPrompts(prompts)).toHaveLength(1)
  expect(compactions).toEqual([{ trigger: 'auto', instructions: COMPACT_INSTRUCTIONS }])
})

test('work after a checkpoint is checkpointed again before the next compaction', async ($, on) => {
  const world: World = { hasBeads: true }
  const { prompts, compactions, clock } = engine(on, world)
  await warmUp($, clock, world)

  await clock.advance(54 * MINUTE)
  await autoCompact($, clock)
  await completeTurn($, clock)

  // The user comes back and works on, then steps away again.
  await completeTurn($, clock)
  await clock.advance(54 * MINUTE)
  const held = await autoCompact($, clock)

  expect(held.skip).toMatch(/^Beads checkpoint first/)
  expect(checkpointPrompts(prompts)).toHaveLength(2)
  expect(compactions).toEqual([])
})

test('a /compact right after a checkpoint goes straight through', async ($, on) => {
  const world: World = { hasBeads: true }
  const { prompts, compactions, clock } = engine(on, world)
  await warmUp($, clock, world)

  await clock.advance(54 * MINUTE)
  await autoCompact($, clock)
  await completeTurn($, clock)

  const result = await typedCompact($, clock)
  expect(result.skip).toBeUndefined()
  expect(checkpointPrompts(prompts)).toHaveLength(1)
  expect(compactions).toEqual([{ trigger: 'manual', instructions: COMPACT_INSTRUCTIONS }])
})

test('a summary prepared ahead of time keeps bead IDs and is never held', async ($, on) => {
  const world: World = { hasBeads: true }
  const { prompts, compactions, clock } = engine(on, world)
  await warmUp($, clock, world)
  await clock.advance(54 * MINUTE)

  const result = await $.session.compact({ trigger: 'precompute', messages: [SUMMARY] } as never)
  await clock.settle()

  expect(result.skip).toBeUndefined()
  expect(prompts).toEqual([])
  expect(compactions).toEqual([{ trigger: 'precompute', instructions: COMPACT_INSTRUCTIONS }])
})

test('switched off, /compact goes straight through', { options: { checkpoint: false } }, async ($, on) => {
  const world: World = { hasBeads: true, tokens: 150_000 }
  const { prompts, compactions, clock } = engine(on, world)
  await warmUp($, clock, world)
  await completeTurn($, clock)

  const result = await typedCompact($, clock)
  expect(result.skip).toBeUndefined()
  expect(prompts).toEqual([])
  expect(compactions).toHaveLength(1)
})

test('outside a beads workspace /compact goes straight through', async ($, on) => {
  const world: World = {}
  const { prompts, compactions, clock } = engine(on, world)
  await warmUp($, clock, world)

  const result = await typedCompact($, clock)
  expect(result.skip).toBeUndefined()
  expect(prompts).toEqual([])
  expect(compactions).toHaveLength(1)
})
