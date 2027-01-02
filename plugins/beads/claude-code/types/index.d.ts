export type BeadsState = {
  latest?: { id: string; title: string }
  others: number
  ready: number
  due: number
  // Persistent memories (`bd remember`) and the estimated tokens `bd prime`
  // injects, when bd could report them.
  memories?: number
  primeTokens?: number
  // Set when the repo keeps its beads on a Dolt server rather than in
  // an embedded database: where it is, and whether the last refresh reached it.
  server?: { address: string; isReachable: boolean }
}

// How an embedded database stands against its Dolt remote, as the last run
// of bin/bd-sync-report found it: `ok` (the remote answered), `offline`,
// `conflict` (a sync halted on a merge conflict) or `error`. `ahead` and
// `behind` are Dolt commits, and `ahead` also counts the bd writes the
// session has made since. Null where there is no remote to compare with, and
// until a run has managed to look.
export type SyncState = {
  state: 'ok' | 'offline' | 'conflict' | 'error'
  ahead: number
  behind: number
}

// Where the pre-compaction checkpoint stands.
// `phase` runs once per compaction cycle, for the checkpoint near the
// auto-compact point: `idle`, none yet; `queued`, its prompt waits for the
// session to go idle; `running`, its turn is under way; `done`, it ran.
// `isUpToDate`: no other turn has ended since the last checkpoint, so a
// compaction now loses nothing beads lacks, and goes through.
// `held` is a /compact put on hold for the checkpoint, with the user's own
// instructions, finished once the checkpoint's turn ends.
// `lastTurnAt`: when the main conversation's last turn ended, which tells an
// idle compaction from one at the auto-compact point.
// `isPrimeDue` asks for `bd prime` beside the next prompt after a compaction.
export type CheckpointState = {
  phase: 'idle' | 'queued' | 'running' | 'done'
  isUpToDate: boolean
  writes: number
  held?: { instructions?: string }
  lastTurnAt?: number
  isPrimeDue: boolean
}

declare module 'claude-code' {
  interface PluginState {
    beads: {
      beads: BeadsState | null
      checkpoint: CheckpointState
      sync: SyncState | null
      // The bd writes this session has made since a sync last left nothing to
      // send. Kept apart from `sync`, which is null whenever the remote could
      // not be read, so the sync at exit does not depend on that reading.
      unsent: number
    }
  }
}
