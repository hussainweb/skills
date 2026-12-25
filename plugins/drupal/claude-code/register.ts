import type { EngineInterface, Register } from 'claude-code'

import { callsDrush, describe, drushDenial, runsThroughDr, siteOf } from '../core/site'
import type { Site } from '../core/site'

// The site in the session's folder, or undefined when it is not a Drupal
// project. Read fresh each time: `composer update` changes the answer.
const siteHere = async ($: EngineInterface): Promise<Site | undefined> => {
  try {
    const lock = await $.fs.read(`${await $.session.cwd()}/composer.lock`)

    return typeof lock === 'string' ? siteOf(lock) : undefined
  } catch {
    return undefined
  }
}

export const register: Register = on => {
  // What the model should know before it touches the site: which Drupal and
  // which CLI. One short section, and none outside a Drupal project. The
  // engine keeps a thread's answer, so this describes the site as the thread
  // found it; the guard below reads the lock again on every call.
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    const site = await siteHere($)
    if (site === undefined) return composed

    return {
      ...composed,
      sections: [
        ...composed.sections,
        { id: `${$.plugin.name}:site`, text: describe(site), scope: 'session' as const },
      ],
    }
  }).catch(($, e, next) => next(e))

  // Drush 15 has no `drush` command: its script prints a pointer and exits 1.
  // Stop the call before it runs and say what to run instead. A guard that
  // fails lets the call through: a bug here must not stop every command.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (!callsDrush(e.command)) return next(e)

    const site = await siteHere($)

    return site !== undefined && runsThroughDr(site)
      ? { deny: drushDenial($.plugin.name, site) }
      : next(e)
  }).catch(($, e, next) => next(e))
}
