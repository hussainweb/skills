export type BeadsState = {
  latest?: { id: string; title: string }
  others: number
  ready: number
  due: number
  // Persistent memories (`bd remember`) and the estimated tokens `bd prime`
  // injects, when bd could report them.
  memories?: number
  primeTokens?: number
  // Set when the repo keeps its beads on a central Dolt server rather than in
  // an embedded database: where it is, and whether the last refresh reached it.
  central?: { server: string; isReachable: boolean }
}

declare module 'claude-code' {
  interface PluginState {
    beads: { beads: BeadsState | null }
  }
}
