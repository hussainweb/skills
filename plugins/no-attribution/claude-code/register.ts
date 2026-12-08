import type { EngineInterface, Register } from 'claude-code'

import {
  commits,
  denial,
  findAttribution,
  isForgeWrite,
  messageFiles,
  publishes,
  strings,
} from '../core/attribution'

const readText = async ($: EngineInterface, path: string): Promise<string> => {
  try {
    const read = await $.fs.read(path)

    return typeof read === 'string' ? read : ''
  } catch {
    return ''
  }
}

// How recent HEAD must be to count as the commit the command just made.
const FRESH_SECONDS = 60

// The attribution line in the commit a command just made, or undefined. Only
// for a command that runs in the session's folder: after a `cd` or `git -C`
// the HEAD read here could be another repository's.
const leftInCommit = async ($: EngineInterface, command: string): Promise<string | undefined> => {
  if (/(?:^|[\s;&|(])cd\s|\s-C\s/.test(command)) return undefined
  try {
    const { exitCode, stdout } = await $.process.run(['git', 'log', '-1', '--format=%ct%n%B'], {
      timeoutMs: 5_000,
    })
    if (exitCode !== 0) return undefined
    const [time = '', ...body] = stdout.split('\n')
    if (Date.now() / 1000 - Number(time) > FRESH_SECONDS) return undefined

    return findAttribution(body.join('\n'))
  } catch {
    return undefined
  }
}

export const register: Register = on => {
  // At the source: the engine asks the model for no trailer and no footer,
  // whatever its default or a reminder says.
  on('attribution.text', { kind: 'commit' }, () => ({ text: '' }))
  on('attribution.text', { kind: 'pr' }, () => ({ text: '' }))

  // The backstop: a commit or a forge post that still carries attribution,
  // in the command or in the file it reads its message from, does not run.
  // What gets past it (an amend that keeps a message, a message from a
  // template) is reported to the model after the commit, never rewritten.
  // A guard that fails lets the call through: a bug here must not stop
  // every commit.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (!publishes(e.command)) return next(e)

    const texts = [e.command]
    for (const path of messageFiles(e.command)) texts.push(await readText($, path))

    for (const text of texts) {
      const line = findAttribution(text)
      if (line !== undefined) return { deny: denial($.plugin.name, line) }
    }

    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError === true || !commits(e.command)) return ran

    const line = await leftInCommit($, e.command)
    if (line === undefined) return ran

    return {
      ...ran,
      context: [
        ...(ran.context ?? []),
        `${$.plugin.name}: the commit just made still carries AI attribution (\`${line}\`), ` +
          'which the user has turned off. Amend it to remove that line before it is pushed.',
      ],
    }
  }).catch(($, e, next) => next(e))

  on('tool.call', ($, e, next) => {
    if (!isForgeWrite(e.tool)) return next(e)

    const line = findAttribution(strings(e).join('\n'))

    return line === undefined ? next(e) : { deny: denial($.plugin.name, line) }
  }).catch(($, e, next) => next(e))
}
