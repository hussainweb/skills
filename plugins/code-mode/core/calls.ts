// What a shell command authenticates against, and when a run of such commands
// is worth a reminder. Pure: no file, process or clock access, so the Claude
// Code mod, the command hook and the Opencode plugin all share it.
//
// The reading of a command is a heuristic. It sees `ssh host`, `scp`, `rsync`
// to a remote, the 1Password CLI and `sudo` where the command line names them;
// it does not see what a script file or a loop does. It only ever leads to a
// reminder, so a miss or a false match costs a sentence, never a command.

// `op`, `sudo`, or `ssh:<host>`.
export type Target = string

// Per target, when it was last seen (milliseconds), oldest first.
export type Seen = Record<Target, number[]>

// A task done as the skill asks takes two or three scripts: look, act,
// confirm. The fourth authentication against one target inside the window is
// the sign of one-liners.
export const THRESHOLD = 4
export const WINDOW_MS = 20 * 60_000

// The words of each simple command in a script, command substitutions
// included, whatever quoting they sit in. Single-quoted text and here-document
// bodies are data: a `sudo` inside `ssh host '...'` runs over there.
export const commands = (source: string): string[][] => {
  const found: string[][] = []
  let i = 0

  const read = (closer: string | undefined): void => {
    let words: string[] = []
    let word: string | undefined
    let depth = 0
    const pending: string[] = []

    const endWord = () => {
      if (word !== undefined) words.push(word)
      word = undefined
    }
    const endCommand = () => {
      endWord()
      if (words.length > 0) found.push(words)
      words = []
    }
    const add = (text: string) => {
      word = (word ?? '') + text
    }
    const substitution = (): boolean => {
      if (source[i] === '$' && source[i + 1] === '(' && source[i + 2] !== '(') {
        i += 2
        read(')')
        add('$()')
        return true
      }
      if (source[i] === '`') {
        i += 1
        read('`')
        add('$()')
        return true
      }
      return false
    }
    const skipBodies = () => {
      for (const marker of pending.splice(0)) {
        while (i < source.length) {
          const end = source.indexOf('\n', i)
          const line = source.slice(i, end === -1 ? source.length : end)
          i = end === -1 ? source.length : end + 1
          if (line.trim() === marker) break
        }
      }
    }

    while (i < source.length) {
      const char = source[i] as string

      if (closer === '`' && char === '`') {
        i += 1
        break
      }
      if (closer === ')' && char === ')' && depth === 0) {
        i += 1
        break
      }
      if (substitution()) continue

      if (char === "'") {
        const end = source.indexOf("'", i + 1)
        add(source.slice(i + 1, end === -1 ? source.length : end))
        i = end === -1 ? source.length : end + 1
      } else if (char === '"') {
        i += 1
        add('')
        while (i < source.length && source[i] !== '"') {
          if (substitution()) continue
          if (source[i] === '\\') i += 1
          add(source[i] ?? '')
          i += 1
        }
        i += 1
      } else if (char === '\\') {
        if (source[i + 1] !== '\n') add(source[i + 1] ?? '')
        i += 2
      } else if (char === '#' && word === undefined) {
        const end = source.indexOf('\n', i)
        i = end === -1 ? source.length : end
      } else if (char === '<' && source[i + 1] === '<' && source[i + 2] !== '<') {
        const marker = /^<<-?\s*(?:'([^']*)'|"([^"]*)"|\\?([^\s;&|<>()]+))/.exec(source.slice(i))
        endWord()
        if (marker === null) {
          i += 2
        } else {
          pending.push(marker[1] ?? marker[2] ?? marker[3] ?? '')
          i += marker[0].length
        }
      } else if (char === '\n') {
        endCommand()
        i += 1
        skipBodies()
      } else if (char === '&' && (source[i - 1] === '>' || source[i + 1] === '>')) {
        // `2>&1` and `&>file` are redirections, not the end of a command.
        endWord()
        i += 1
        while (/\d/.test(source[i] ?? '') && source[i - 1] !== ' ') i += 1
      } else if (char === ';' || char === '&' || char === '|') {
        endCommand()
        i += 1
      } else if (char === '(' || char === '{') {
        if (word === undefined) {
          endCommand()
          if (char === '(') depth += 1
        } else {
          add(char)
        }
        i += 1
      } else if (char === ')') {
        endCommand()
        depth = Math.max(0, depth - 1)
        i += 1
      } else if (char === ' ' || char === '\t' || char === '<' || char === '>') {
        endWord()
        i += 1
      } else {
        add(char)
        i += 1
      }
    }
    endCommand()
  }

  read(undefined)

  return found
}

// Words that run the command after them.
const WRAPPERS = new Set(['command', 'exec', 'nohup', 'time', 'env', 'timeout', 'nice', 'stdbuf'])

// The command itself: past `VAR=value` words and wrappers such as `env` or
// `timeout 30`.
const unwrap = (words: string[]): string[] => {
  let rest = words
  for (;;) {
    const [first, ...others] = rest
    if (first === undefined) return rest
    if (/^[A-Za-z_]\w*=/.test(first)) {
      rest = others
      continue
    }
    if (!WRAPPERS.has(first)) return rest
    rest = others
    while (rest[0] !== undefined && /^(?:-|\d+(?:\.\d+)?[smhd]?$)/.test(rest[0])) rest = rest.slice(1)
  }
}

// ssh options that take a value, as `-p 22` or `-p22`.
const SSH_VALUED = 'BbcDEeFIiJLlmOopQRSWw'

// The host an `ssh` command connects to, or undefined when it opens no new
// authenticated connection: a control command, a query, or a call that says
// it shares a connection.
const sshHost = (args: string[]): string | undefined => {
  let host: string | undefined

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] as string
    if (!arg.startsWith('-') || arg.length === 1) {
      host = arg
      break
    }
    for (let j = 1; j < arg.length; j += 1) {
      const flag = arg[j] as string
      if (flag === 'G' || flag === 'V') return undefined
      if (!SSH_VALUED.includes(flag)) continue
      const value = j + 1 < arg.length ? arg.slice(j + 1) : (args[(i += 1)] ?? '')
      if (flag === 'O' || flag === 'Q' || flag === 'S') return undefined
      if (flag === 'o' && /^control(?:master|path)/i.test(value)) return undefined
      break
    }
  }

  return host === undefined ? undefined : hostOf(host)
}

const hostOf = (destination: string): string =>
  destination
    .replace(/^ssh:\/\//, '')
    .replace(/^[^@/]*@/, '')
    .replace(/[:/].*$/, '')
    .toLowerCase()

// The remote host in an `scp` or `rsync` argument list: `[user@]host:path`.
const remoteHost = (args: string[]): string | undefined => {
  for (const arg of args) {
    const match = /^(?:scp:\/\/)?(?:[^@\s/:]+@)?([\w.$-]{2,}):/.exec(arg)
    if (match !== null && !arg.startsWith('-')) return (match[1] as string).toLowerCase()
  }

  return undefined
}

// `op` subcommands that never ask the user to authorize.
const OP_QUIET = new Set(['completion', 'update', 'signout', 'help'])

const targetOf = (words: string[]): Target | undefined => {
  const [first, ...args] = unwrap(words)
  if (first === undefined) return undefined
  const name = first.slice(first.lastIndexOf('/') + 1)

  if (name === 'op') {
    const sub = args.find(arg => !arg.startsWith('-'))

    return sub === undefined || OP_QUIET.has(sub) ? undefined : 'op'
  }
  if (name === 'sudo') {
    // `-n` never prompts, `-k` and `-K` only forget.
    return args[0] !== undefined && /^-[a-zA-Z]*[nkK]/.test(args[0]) ? undefined : 'sudo'
  }
  if (name === 'ssh') {
    const host = sshHost(args)

    return host === undefined || host === '' ? undefined : `ssh:${host}`
  }
  if (name === 'scp' || name === 'rsync') {
    const host = remoteHost(args)

    return host === undefined ? undefined : `ssh:${host}`
  }

  return undefined
}

// Every authentication a command line asks for, one entry per occurrence.
export const targets = (command: string): Target[] => {
  const found: Target[] = []
  for (const words of commands(command)) {
    const target = targetOf(words)
    if (target !== undefined) found.push(target)
  }

  return found
}

// Note the targets as seen now, and answer those that just reached the
// threshold inside the window. A target that is answered starts over, so the
// next reminder for it is another THRESHOLD calls away.
export const record = (seen: Seen, found: Target[], now: number): Target[] => {
  const due: Target[] = []
  for (const target of found) {
    const times = (seen[target] ?? []).filter(time => now - time < WINDOW_MS)
    times.push(now)
    if (times.length >= THRESHOLD) {
      delete seen[target]
      if (!due.includes(target)) due.push(target)
    } else {
      seen[target] = times
    }
  }
  for (const target of Object.keys(seen)) {
    if ((seen[target] ?? []).every(time => now - time >= WINDOW_MS)) delete seen[target]
  }

  return due
}

const label = (target: Target): string => {
  if (target === 'op') return 'the 1Password CLI (`op`)'
  if (target === 'sudo') return '`sudo`'

  return `SSH to \`${target.slice(4)}\``
}

// What the model reads. It is advice, and says so: a run of calls that were
// already whole scripts is the agent working as asked.
export const reminder = (plugin: string, due: Target[]): string =>
  `${plugin}: ${THRESHOLD} commands in the last ${WINDOW_MS / 60_000} minutes authenticated with ` +
  `${due.map(label).join(' and ')}. Each one can put an approval prompt in front of the user. ` +
  'List the steps you already know and run them as one script: one connection to the host, one ' +
  'read of each secret, decisions you can state in advance written as conditionals. Start a new ' +
  'script only where a result needs your judgement. The batch-interactive-calls skill has the ' +
  'patterns. If those commands were already such scripts, carry on.'
