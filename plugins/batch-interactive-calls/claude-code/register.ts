import type { Register } from 'claude-code'

import { record, reminder, targets, type Seen, type Target } from '../core/calls'

const read = (command: string): Target[] => {
  try {
    return targets(command)
  } catch {
    return []
  }
}

export const register: Register = on => {
  // The session's counts. A reload starts them over, which costs at most one
  // late reminder.
  const seen: Seen = {}

  // After a shell command that authenticates (SSH, the 1Password CLI, sudo)
  // has run, count it. When a run of them reaches the threshold the model is
  // told once, beside the command's result. The command always runs as
  // given: nothing here denies, asks or rewrites.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const found = read(e.command)
    const ran = await next(e)
    if (found.length === 0 || ran.deny !== undefined) return ran

    // The command has run: whatever goes wrong from here, its result stands.
    try {
      const due = record(seen, found, Date.now())
      if (due.length === 0) return ran

      return { ...ran, context: [...(ran.context ?? []), reminder($.plugin.name, due)] }
    } catch {
      return ran
    }
  })
}
