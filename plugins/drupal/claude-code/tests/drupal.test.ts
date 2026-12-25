import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const lock = (core: string, drush?: string): string =>
  JSON.stringify({
    packages: [
      { name: 'drupal/core', version: core },
      ...(drush === undefined ? [] : [{ name: 'drush/drush', version: drush }]),
    ],
    'packages-dev': [],
  })

// The engine beneath the plugin: a composer.lock (or none), an empty system
// prompt, and a shell that records what it ran.
const engine = (on: On, lockText?: string, files: Record<string, string> = {}) => {
  const ran: string[] = []

  on('session.cwd', () => ({ value: '/site' }))
  on('fs.read', (_$, e) => {
    const name = Object.keys(files).find(path => e.path.endsWith(path))
    if (name !== undefined) return { value: files[name] ?? '' }
    if (lockText === undefined || !e.path.endsWith('/composer.lock')) {
      throw new Error(`no such file: ${e.path}`)
    }

    return { value: lockText }
  })
  on('prompt.compose', () => ({
    sections: [{ id: 'core:intro', text: 'intro', scope: 'shared' as const }],
  }))
  on('tool.call', (_$, e) => {
    ran.push('command' in e ? String(e.command) : e.tool)

    return { result: '' } as never
  })

  return ran
}

// Everything a system prompt is composed from, as the engine would hand it in.
const COMPOSE = {
  model: 'claude-test',
  promptModel: 'claude-test',
  surfaces: ['terminal' as const],
  tools: ['Bash'],
  outputStyle: null,
  traits: [],
}

const stopped = (result: { deny?: string; isError?: boolean }) =>
  result.deny !== undefined || result.isError === true

test('a Drupal project gets one section naming its versions and CLI', async ($, on) => {
  engine(on, lock('11.5.1', '15.0.0'))

  const { sections } = await $.prompt.compose(COMPOSE)
  const added = sections.find(section => section.id.endsWith(':site'))

  expect(sections.length).toBe(2)
  expect(added?.scope).toBe('session')
  expect(added?.text).toContain('core 11.5.1')
  expect(added?.text).toContain('no `drush` command')
})

test('a Drush 13 site is told to use drush', async ($, on) => {
  engine(on, lock('11.4.15', '13.8.1'))

  const { sections } = await $.prompt.compose(COMPOSE)

  expect(sections.at(-1)?.text).toContain('run commands as `vendor/bin/drush`')
})

test('outside a Drupal project the prompt is left alone', async ($, on) => {
  engine(on)
  expect((await $.prompt.compose(COMPOSE)).sections.length).toBe(1)
})

test('a lock without drupal/core adds nothing', async ($, on) => {
  engine(on, JSON.stringify({ packages: [{ name: 'laravel/framework', version: 'v12.0.0' }] }))
  expect((await $.prompt.compose(COMPOSE)).sections.length).toBe(1)
})

test('drush on a Drush 15 site does not run and names dr', async ($, on) => {
  const ran = engine(on, lock('12.0.1', '15.0.0'))

  const result = await $.tool.call({ tool: 'Bash', command: 'vendor/bin/drush deploy' })

  expect(stopped(result)).toBe(true)
  expect(JSON.stringify(result)).toContain('vendor/bin/dr <command>')
  expect(ran).toEqual([])
})

test('drush on a Drush 13 site runs', async ($, on) => {
  const ran = engine(on, lock('11.5.1', '13.8.1'))

  await $.tool.call({ tool: 'Bash', command: 'vendor/bin/drush cr' })

  expect(ran).toEqual(['vendor/bin/drush cr'])
})

test('dr, and commands that only mention drush, run on a Drush 15 site', async ($, on) => {
  const ran = engine(on, lock('12.0.1', '15.0.0'))
  const commands = ['vendor/bin/dr cache:rebuild', 'composer require drush/drush:^15', 'grep -rn drush scripts/']

  for (const command of commands) await $.tool.call({ tool: 'Bash', command })

  expect(ran).toEqual(commands)
})

test('drush outside a Drupal project runs', async ($, on) => {
  const ran = engine(on)

  await $.tool.call({ tool: 'Bash', command: 'drush cr' })

  expect(ran).toEqual(['drush cr'])
})

const MODULE = JSON.stringify({ name: 'drupal/example', type: 'drupal-module' })
const DRUPAL_REMOTE = '[remote "origin"]\n\turl = git@git.drupal.org:project/example.git\n'
const OWN_REMOTE = '[remote "origin"]\n\turl = git@github.com:acme/site.git\n'

test('a checkout of a drupal.org project is pointed at the contribution skills', async ($, on) => {
  engine(on, undefined, { '/composer.json': MODULE, '/.git/config': DRUPAL_REMOTE })

  const { sections } = await $.prompt.compose(COMPOSE)

  expect(sections.length).toBe(2)
  expect(sections.at(-1)?.id.endsWith(':contrib')).toBe(true)
  expect(sections.at(-1)?.text).toContain('mglaman/mstack')
})

test('a module in a repository of its own elsewhere gets no contribution note', async ($, on) => {
  engine(on, undefined, { '/composer.json': MODULE, '/.git/config': OWN_REMOTE })
  expect((await $.prompt.compose(COMPOSE)).sections.length).toBe(1)
})

test('a site with a drupal.org remote but no extension type gets no contribution note', async ($, on) => {
  engine(on, undefined, {
    '/composer.json': JSON.stringify({ name: 'acme/site', type: 'project' }),
    '/.git/config': DRUPAL_REMOTE,
  })
  expect((await $.prompt.compose(COMPOSE)).sections.length).toBe(1)
})
