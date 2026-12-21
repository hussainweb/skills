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

// Where the pre-compaction checkpoint stands since the last compaction.
// `idle`: none yet. `queued`: its prompt waits for the session to go idle.
// `running`: its turn is under way. `done`: it ran, so a compaction goes
// through. `held` is a /compact put on hold for the checkpoint, with the
// user's own instructions, finished once the checkpoint's turn ends.
// `isPrimeDue` asks for `bd prime` beside the next prompt after a compaction.
export type CheckpointState = {
  phase: 'idle' | 'queued' | 'running' | 'done'
  writes: number
  held?: { instructions?: string }
  isPrimeDue: boolean
}

declare module 'claude-code' {
  interface PluginState {
    beads: { beads: BeadsState | null; checkpoint: CheckpointState }
  }
}
