// What a Drupal project's composer.lock says about the site, and what that
// means for the agent working in it. Pure functions: each agent's hook reads
// the file its own way and hands the text in.

export type Site = {
  // Installed versions as composer.lock records them, e.g. `11.5.1`.
  core: string
  // undefined when Drush is not a dependency.
  drush?: string
}

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}

const major = (version: string | undefined): number | undefined => {
  const found = version === undefined ? null : /^v?(\d+)\./.exec(version)

  return found === null ? undefined : Number(found[1])
}

const minor = (version: string): number => Number(/^v?\d+\.(\d+)/.exec(version)?.[1] ?? 0)

// The site a composer.lock describes, or undefined when it is not a Drupal
// project (or not a lock file at all).
export const siteOf = (lockText: string): Site | undefined => {
  let lock: Record<string, unknown>
  try {
    lock = record(JSON.parse(lockText))
  } catch {
    return undefined
  }

  const versions = new Map<string, string>()
  for (const list of [lock.packages, lock['packages-dev']]) {
    if (!Array.isArray(list)) continue
    for (const entry of list) {
      const { name, version } = record(entry)
      if (typeof name === 'string' && typeof version === 'string') versions.set(name, version)
    }
  }

  const core = versions.get('drupal/core')
  if (core === undefined) return undefined

  return { core, drush: versions.get('drush/drush') }
}

// True when the folder is a checkout of a drupal.org project: its
// composer.json declares a Drupal extension and its git remotes include
// drupal.org's GitLab. A custom module in a site's own repository is neither.
export const isContribCheckout = (composerText: string, gitConfigText: string): boolean => {
  let type: unknown
  try {
    type = record(JSON.parse(composerText)).type
  } catch {
    return false
  }
  if (typeof type !== 'string' || !/^drupal-(?:module|theme|profile|recipe)$/.test(type)) {
    return false
  }

  return /url\s*=.*\bgit\.(?:drupalcode|drupal)\.org[:/]/.test(gitConfigText)
}

// What an agent should know in such a checkout. This plugin covers the code;
// the contribution process is another author's skill set, named and not
// copied here.
export const CONTRIB_NOTE =
  'This folder is a checkout of a drupal.org project. This plugin\'s skills cover the code. ' +
  'For the contribution process (issue forks, merge requests, GitLab CI, issue and release ' +
  'notes), use the `drupalorg-workflow`, `drupalorg-mr-review`, `drupalorg-writing` and ' +
  '`drupalorg-release` skills from mglaman/mstack. If they are not installed, tell the user ' +
  'once and offer the install command: `npx skills add mglaman/mstack`, or in Claude Code ' +
  '`/plugin marketplace add mglaman/mstack` then `/plugin install mstack@mstack`. Do not ' +
  'install it yourself.'

// Drush 15 moved its commands onto Drupal core's `dr`; its `drush` script
// only prints a pointer and exits 1. A 14.x dev build behaves the same.
export const runsThroughDr = (site: Site): boolean => (major(site.drush) ?? 0) >= 14

// The lines an agent should know before it touches the site. Kept short: it
// is read at the start of every session in a Drupal project.
export const describe = (site: Site): string => {
  const coreMajor = major(site.core)
  const lines = [`This project is a Drupal site: core ${site.core}.`]

  if (coreMajor === undefined) {
    lines.push('The core version is not a tagged release; check `composer show drupal/core`.')
  } else if (coreMajor <= 10) {
    lines.push(
      `Drupal ${coreMajor} is end of life. Write nothing new for it; the drupal-upgrade skill ` +
        'and its archive reference cover getting the site to Drupal 11.',
    )
  } else if (coreMajor === 11) {
    lines.push(
      minor(site.core) >= 5
        ? 'It is on 11.5, the release a site must reach before Drupal 12. Code must run on PHP 8.3.'
        : 'It must reach 11.5 before it can move to Drupal 12; APIs added in later 11.x minors ' +
            'are not available yet. Code must run on PHP 8.3.',
    )
  } else {
    lines.push('Drupal 12 needs PHP 8.5; deprecated 11.x APIs still run and go in Drupal 13.')
  }

  if (site.drush === undefined) {
    lines.push(
      (coreMajor ?? 0) >= 12 || (coreMajor === 11 && minor(site.core) >= 4)
        ? 'Drush is not installed: the only CLI is core\'s `vendor/bin/dr`.'
        : 'Drush is not installed.',
    )
  } else if (runsThroughDr(site)) {
    lines.push(
      `Drush ${site.drush} has no \`drush\` command: run its commands through core's ` +
        '`vendor/bin/dr` (`dr updatedb`, `dr config:import`, `dr cache:rebuild`). ' +
        'Use `--no-interaction` where Drush 13 took `--yes`, and `--url` for `--uri`. ' +
        'Follow `dr deploy` with a separate `dr cache:rebuild`: deploy does not fully rebuild caches. ' +
        'Module commands are `#[AsCommand]` classes in `src/Command/`.',
    )
  } else {
    lines.push(
      `Drush ${site.drush}: run commands as \`vendor/bin/drush\`.` +
        (coreMajor === 11
          ? ' Drupal 12 needs Drush 15, where they run through `vendor/bin/dr` instead.'
          : ''),
    )
  }

  return lines.join(' ')
}

// Words that run another program and are followed by that program's name.
const WRAPPERS =
  /^(?:sudo|time|nice|env|command|exec|php|ddev(?:\s+exec)?|lando(?:\s+ssh\s+-c)?|fin(?:\s+exec)?)\s+/

// True when the shell command runs `drush` as a program, in any of its
// simple commands. A word that merely mentions drush (`grep drush`,
// `composer require drush/drush`, `which drush`) does not count, and neither
// does a command on another host or in another folder, where the site this
// hook knows about is not the one being addressed.
export const callsDrush = (command: string): boolean => {
  if (/(?:^|[\s;&|(])(?:cd|ssh|pushd)\s/.test(command)) return false

  return command.split(/&&|\|\||[;|(\n]/).some(part => {
    let rest = part.trim()
    for (;;) {
      const next = rest.replace(/^[A-Za-z_][A-Za-z0-9_]*=\S*\s+/, '').replace(WRAPPERS, '')
      if (next === rest) break
      rest = next
    }
    rest = rest.replace(/^["']/, '')

    return /^(?:(?:\S*\/)?bin\/|\.\/)?drush(?:["']?(?:\s|$))/.test(rest)
  })
}

// What the agent reads in place of running the command.
export const drushDenial = (plugin: string, site: Site): string =>
  `${plugin}: this site has Drush ${site.drush}, which has no \`drush\` command (the script only ` +
  'prints "call dr" and exits 1). Run the same command through Drupal core\'s CLI: ' +
  '`vendor/bin/dr <command>`, or `ddev exec dr <command>` under DDEV. Write command names in ' +
  'full where a short alias fails (`dr list` shows what exists), use `--no-interaction` in place ' +
  'of `--yes`/`-y` and `--url` in place of `--uri`/`-l`, and follow `dr deploy` with a separate ' +
  '`dr cache:rebuild`. Site aliases, `sql:sync`, `rsync`, `site:install` and `generate` are not ' +
  'in Drush 15.'
