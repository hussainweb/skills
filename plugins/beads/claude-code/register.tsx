import { atom, read, update } from 'claude-code'
import type {
  AbovePromptRow,
  EngineInterface,
  ProcessRunInit,
  ProcessRunResult,
  Register,
} from 'claude-code'

import type { BeadsState, CheckpointState } from './types'
import {
  type Bead,
  type Storage,
  CHECKPOINT_FLOOR_PERCENT,
  CHECKPOINT_PROMPT,
  IDLE_COMPACTION_MS,
  countBdWrites,
  countMemories,
  describeWrites,
  estimateTokens,
  formatTokens,
  isNearAutoCompact,
  parseBeads,
  parseStorage,
  summariseBeads,
  withBeadInstructions,
} from './beads'

// Events fill this and the band only reads it, so drawing runs no commands.
const beads = atom({ plugin: 'beads', key: 'beads' } as const, null)

const FRESH: CheckpointState = { phase: 'idle', isUpToDate: false, writes: 0, isPrimeDue: false }

const checkpoint = atom({ plugin: 'beads', key: 'checkpoint' } as const, FRESH)

const TITLE_CHARS = 40

const truncate = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// A command's result, or null when it could not run at all: not installed,
// past its timeout, or a session that runs no commands. Every case reads as
// "nothing to show", never as a failed hook.
const run = async (
  $: EngineInterface,
  argv: string[],
  init: ProcessRunInit,
): Promise<ProcessRunResult | null> => {
  try {
    return await $.process.run(argv, init)
  } catch {
    return null
  }
}

const bd = async ($: EngineInterface, args: string[]): Promise<Bead[] | undefined> => {
  const ran = await run($, ['bd', ...args, '--brief', '--json'], { timeoutMs: 10_000 })

  return ran?.exitCode === 0 ? parseBeads(ran.stdout) : undefined
}

const memoryCount = async ($: EngineInterface): Promise<number | undefined> => {
  const ran = await run($, ['bd', 'memories', '--json'], { timeoutMs: 10_000 })

  return ran?.exitCode === 0 ? countMemories(ran.stdout) : undefined
}

// What a session-start hook running `bd prime` adds to the context.
const primeTokens = async ($: EngineInterface): Promise<number | undefined> => {
  const ran = await run($, ['bd', 'prime'], { timeoutMs: 10_000 })

  return ran?.exitCode === 0 && ran.stdout.length > 0 ? estimateTokens(ran.stdout) : undefined
}

const storage = async ($: EngineInterface): Promise<Storage | undefined> => {
  const ran = await run($, ['bd', 'context', '--json'], { timeoutMs: 10_000 })

  return ran?.exitCode === 0 ? parseStorage(ran.stdout) : undefined
}

// Only an embedded database lags its remote. On a Dolt server every write is
// already there, and a pull would run inside the server against its own remote.
const pullBeads = async ($: EngineInterface): Promise<void> => {
  if ((await storage($))?.mode !== 'embedded') return

  await run($, ['bd', 'dolt', 'pull', '--quiet'], { timeoutMs: 10_000 })
}

// bd takes a few tenths of a second per call, so this is never waited on.
const refreshBeads = async ($: EngineInterface) => {
  const [inProgress, ready, deferred, memories, prime, store] = await Promise.all([
    bd($, ['list', '--status', 'in_progress']),
    bd($, ['ready', '--limit', '0']),
    bd($, ['list', '--deferred']),
    memoryCount($),
    primeTokens($),
    storage($),
  ])
  const address = store?.mode === 'server' ? store.server : undefined
  const isReachable = inProgress !== undefined && ready !== undefined
  // A server-mode repo whose server is down still gets a row, saying so; an
  // embedded one that fails is not a beads workspace, and gets none.
  const next: BeadsState | null = !isReachable
    ? address === undefined
      ? null
      : { others: 0, ready: 0, due: 0, server: { address, isReachable: false } }
    : {
        ...summariseBeads(
          inProgress,
          ready.length,
          deferred ?? [],
          await $.clock.now(),
          memories,
          prime,
        ),
        ...(address === undefined ? {} : { server: { address, isReachable: true } }),
      }

  await update($, beads, prev => (same(prev, next) ? (prev ?? null) : next))
}

const RUNS_BD = /(^|[\s;&|(])bd\s/

// What `bd prime` prints, or undefined when it has nothing or cannot run.
const prime = async ($: EngineInterface): Promise<string | undefined> => {
  const ran = await run($, ['bd', 'prime'], { timeoutMs: 10_000 })

  return ran?.exitCode === 0 && ran.stdout.trim() !== '' ? ran.stdout : undefined
}

// Queues the checkpoint's prompt. It starts its own turn once the session is
// idle, labelled as the beads plugin's, never as words the user typed. The
// call resolves as the prompt enters; a hook that refused it leaves no
// checkpoint, and a /compact held for it goes through when typed again.
const startCheckpoint = async ($: EngineInterface, why: string) => {
  await update($, checkpoint, (prev): CheckpointState => ({ ...prev, phase: 'queued', writes: 0 }))
  $.ui.toast(`Beads checkpoint: ${why}`)

  const entered = await $.prompt.submit({ text: CHECKPOINT_PROMPT })

  await update($, checkpoint, (prev): CheckpointState =>
    entered.drop === undefined ? { ...prev, phase: 'running' } : { ...prev, phase: 'done', held: undefined },
  )
}

// Whether the session is close enough to the user's own auto-compact point.
// The plain usage call is free; the itemized one, which knows the point, is
// asked for only once the window is well filled.
const isCheckpointDue = async ($: EngineInterface, at: number): Promise<boolean> => {
  const { context } = await $.session.usage()

  if ((context.percent ?? 0) < CHECKPOINT_FLOOR_PERCENT) return false

  const { breakdown } = (await $.session.usage({ breakdown: 'summary' })).context

  return breakdown !== undefined && isNearAutoCompact(breakdown, at)
}

// Finishes a /compact held for the checkpoint, once the session is idle. The
// compaction is the user's own, with their instructions, a turn later.
const resumeHeldCompact = async ($: EngineInterface) => {
  const c = await read($, checkpoint)

  if (c.phase !== 'done' || c.held === undefined) return
  if ((await $.session.info()).state?.status === 'busy') return

  await update($, checkpoint, (prev): CheckpointState => ({ ...prev, held: undefined }))

  // The plugin's own hooks don't hear its own call, so it adds what its
  // session.compact hook would.
  try {
    const result = await $.session.compact({ instructions: withBeadInstructions(c.held.instructions) })

    if (result.skip === undefined) {
      await update($, checkpoint, (prev): CheckpointState => ({ ...FRESH, isPrimeDue: true, lastTurnAt: prev.lastTurnAt }))
    }
  } catch {
    // A turn started first: put it back for the next idle.
    await update($, checkpoint, (prev): CheckpointState => ({ ...prev, held: c.held }))
  }
}

// The band's rows. Each plugin that draws in the band keys its row
// `band:<rank>:<name>`, and each orders the band's rows by that rank in an
// AbovePromptList hook, so they keep one order whichever plugin loads first.
// Sorting rows already in order changes nothing, so it does not matter how
// many of these plugins are loaded. Rows without a rank keep their order after
// the ranked ones.
const rankOf = (row: AbovePromptRow): string => {
  const key = (row.tree as { props?: { key?: unknown } } | null)?.props?.key

  return typeof key === 'string' && key.startsWith('band:') ? key : ''
}

const orderBandRows = (rows: readonly AbovePromptRow[]): AbovePromptRow[] => [
  ...rows.filter(r => rankOf(r) !== '').sort((a, b) => rankOf(a).localeCompare(rankOf(b))),
  ...rows.filter(r => rankOf(r) === ''),
]

export const register: Register = (on, options) => {
  const isCheckpointOn = options.checkpoint !== false
  const checkpointAt = typeof options.checkpointAt === 'number' ? options.checkpointAt : 85

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    void pullBeads($).then(() => refreshBeads($))

    return result
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const result = await next(e)

    if (RUNS_BD.test(e.command)) {
      void refreshBeads($)

      const writes = countBdWrites(e.command)

      if (writes > 0) {
        await update($, checkpoint, prev =>
          prev.phase === 'running' ? { ...prev, writes: prev.writes + writes } : prev,
        )
      }
    }

    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)

    if (e.agentId !== undefined) return result

    void refreshBeads($)

    const c = await read($, checkpoint)
    const now = await $.clock.now()

    if (c.phase === 'running') {
      // An interrupted checkpoint is not run again, and a /compact held for
      // it is not finished behind the user's back: they type it again, and it
      // goes through, as the user turned the checkpoint down.
      const isAborted = e.reason !== 'answer'
      const held = isAborted ? undefined : c.held

      await update($, checkpoint, (prev): CheckpointState => ({
        ...prev,
        phase: 'done',
        isUpToDate: true,
        held,
        lastTurnAt: now,
      }))
      $.ui.toast(
        isAborted
          ? `Beads checkpoint stopped${c.held === undefined ? '' : '; run /compact again'}`
          : `Beads checkpoint: ${describeWrites(c.writes)}${held === undefined ? '' : '; compacting'}`,
      )
      if (held !== undefined) void resumeHeldCompact($)

      return result
    }

    // Any other turn adds what beads may not have yet.
    await update($, checkpoint, (prev): CheckpointState => ({ ...prev, isUpToDate: false, lastTurnAt: now }))

    if (
      isCheckpointOn &&
      c.phase === 'idle' &&
      e.reason === 'answer' &&
      (await read($, beads)) !== null &&
      (await isCheckpointDue($, checkpointAt))
    ) {
      void startCheckpoint($, 'near auto-compaction, recording this session in beads')
    }

    return result
  })

  on('session.state', async ($, e, next) => {
    const result = await next(e)

    if (e.status === 'idle') void resumeHeldCompact($)

    return result
  })

  on('prompt.submit', async ($, e, next) => {
    const c = await read($, checkpoint)

    // After a compaction, the first prompt carries `bd prime`, so the
    // conversation starts again from the tracker's state.
    if (c.isPrimeDue && e.turnId === undefined) {
      await update($, checkpoint, (prev): CheckpointState => ({ ...prev, isPrimeDue: false }))

      const text = await prime($)

      if (text !== undefined) return next({ ...e, context: [...(e.context ?? []), text] })
    }

    return next(e)
  })

  on('session.compact', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)

    // A summary prepared ahead of time is kept for a later compaction, so it
    // is told to keep bead IDs too; it replaces nothing yet.
    if (e.trigger === 'precompute') {
      return next({ ...e, instructions: withBeadInstructions(e.instructions) })
    }

    const c = await read($, checkpoint)
    const isPending = c.phase === 'queued' || c.phase === 'running'
    const isHeld =
      isCheckpointOn && (c.isUpToDate === false || isPending) && (await read($, beads)) !== null

    // A /compact the user typed waits for the checkpoint, then goes on.
    if (isHeld && e.trigger === 'manual') {
      await update($, checkpoint, (prev): CheckpointState => ({ ...prev, held: { instructions: e.instructions } }))
      if (!isPending) void startCheckpoint($, 'recording this session in beads before /compact')

      return {
        skip: 'Beads checkpoint first: the beads plugin records this session in beads, then this /compact continues',
      }
    }

    // An idle compaction waits too, and is not finished by the plugin: the
    // checkpoint's turn warms the cache again, and Claude Code runs idle
    // compaction again once it has been idle as long, finding beads up to
    // date. One at the auto-compact point never waits: the context may have
    // no room left for another turn.
    if (
      isHeld &&
      e.trigger === 'auto' &&
      c.lastTurnAt !== undefined &&
      (await $.clock.now()) - c.lastTurnAt >= IDLE_COMPACTION_MS
    ) {
      if (!isPending) void startCheckpoint($, 'recording this session in beads before idle compaction')

      return {
        skip: 'Beads checkpoint first: the beads plugin records this session in beads; idle compaction runs again later',
      }
    }

    const result = await next({ ...e, instructions: withBeadInstructions(e.instructions) })

    if (result.skip === undefined) {
      await update($, checkpoint, (prev): CheckpointState => ({ ...FRESH, isPrimeDue: true, lastTurnAt: prev.lastTurnAt }))
    }

    return result
  })

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') await update($, checkpoint, (): CheckpointState => FRESH)

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const b = await read($, beads)

    if (e.props.hasSurvey || b === null) {
      return next(e)
    }

    const { Box, Text } = $.ui.resolve(e)

    return b.server?.isReachable === false ? (
      <Box key="band:30:beads">
        <Text wrap="truncate" color="yellow">
          beads server {b.server.address} unreachable
        </Text>
      </Box>
    ) : (
      <Box key="band:30:beads">
        <Text wrap="truncate">
          {b.latest === undefined ? null : (
            <Text>
              <Text color="cyan">◆ {b.latest.id}</Text>
              <Text dimColor> {truncate(b.latest.title, TITLE_CHARS)}</Text>
              {b.others > 0 ? <Text dimColor> (+{b.others})</Text> : null}
              <Text dimColor> · </Text>
            </Text>
          )}
          <Text>{b.ready} ready</Text>
          {b.due > 0 ? <Text color="yellow"> · {b.due} deferred due</Text> : null}
          {b.memories === undefined ? null : (
            <Text dimColor>
              {' · '}
              {b.memories} {b.memories === 1 ? 'memory' : 'memories'}
            </Text>
          )}
          {b.primeTokens === undefined ? null : (
            <Text dimColor> · prime ~{formatTokens(b.primeTokens)} tokens</Text>
          )}
          {b.server === undefined ? null : <Text dimColor> · server</Text>}
        </Text>
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePromptList' }, ($, e, next) =>
    next({ ...e, props: { ...e.props, rows: orderBandRows(e.props.rows) } }),
  )
}
