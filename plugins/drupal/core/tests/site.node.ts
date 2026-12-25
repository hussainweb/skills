import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { callsDrush, describe, isContribCheckout, runsThroughDr, siteOf } from '../site.ts'

const HOOK = fileURLToPath(new URL('../hook.ts', import.meta.url))

const lock = (core: string | undefined, drush?: string, dev = false): string =>
  JSON.stringify({
    packages: [
      { name: 'symfony/console', version: 'v7.4.1' },
      ...(core === undefined ? [] : [{ name: 'drupal/core', version: core }]),
      ...(drush === undefined || dev ? [] : [{ name: 'drush/drush', version: drush }]),
    ],
    'packages-dev': drush !== undefined && dev ? [{ name: 'drush/drush', version: drush }] : [],
  })

const projectWith = (text: string): string => {
  const dir = mkdtempSync(join(tmpdir(), 'drupal-hook-'))
  writeFileSync(join(dir, 'composer.lock'), text)

  return dir
}

const run = (agent: string, input: unknown) =>
  spawnSync(process.execPath, ['--no-warnings', HOOK, '--agent', agent], {
    input: JSON.stringify(input),
    encoding: 'utf8',
  })

test('a lock without drupal/core is not a site', () => {
  assert.equal(siteOf(lock(undefined, '13.8.1')), undefined)
  assert.equal(siteOf('not json'), undefined)
  assert.equal(siteOf('[]'), undefined)
})

test('core and drush versions are read from either package list', () => {
  assert.deepEqual(siteOf(lock('11.5.1', '15.0.0')), { core: '11.5.1', drush: '15.0.0' })
  assert.deepEqual(siteOf(lock('12.0.1', '15.0.0', true)), { core: '12.0.1', drush: '15.0.0' })
  assert.deepEqual(siteOf(lock('11.3.12')), { core: '11.3.12', drush: undefined })
})

test('only Drush 14 and later run through dr', () => {
  assert.equal(runsThroughDr({ core: '11.5.1', drush: '13.8.1' }), false)
  assert.equal(runsThroughDr({ core: '11.5.1', drush: '15.0.0' }), true)
  assert.equal(runsThroughDr({ core: '12.0.1', drush: '14.x-dev' }), true)
  assert.equal(runsThroughDr({ core: '12.0.1' }), false)
})

test('the description names the CLI the site uses', () => {
  assert.match(describe({ core: '11.5.1', drush: '15.0.0' }), /no `drush` command/)
  assert.match(describe({ core: '11.5.1', drush: '15.0.0' }), /separate `dr cache:rebuild`/)
  assert.match(describe({ core: '11.4.15', drush: '13.8.1' }), /run commands as `vendor\/bin\/drush`/)
  assert.match(describe({ core: '11.4.15', drush: '13.8.1' }), /must reach 11\.5/)
  assert.match(describe({ core: '10.6.24', drush: '13.8.1' }), /end of life/)
  assert.match(describe({ core: '12.0.1' }), /only CLI is core's `vendor\/bin\/dr`/)
})

test('drush run as a program is recognised', () => {
  for (const command of [
    'drush cr',
    'vendor/bin/drush deploy',
    './vendor/bin/drush updatedb -y',
    'ddev drush cim',
    'ddev exec drush status',
    'composer install && vendor/bin/drush deploy',
    'DRUSH_OPTIONS_URI=https://x.test php vendor/bin/drush uli',
    'git pull; drush updb',
  ]) {
    assert.equal(callsDrush(command), true, command)
  }
})

test('a mention of drush is not a call', () => {
  for (const command of [
    'composer require drush/drush:^15',
    'grep -rn drush scripts/',
    'which drush',
    'cat vendor/bin/drush',
    'ls vendor/drush/drush/src',
    'vendor/bin/dr deploy',
    'ssh prod drush status',
    'cd ../other-site && vendor/bin/drush cr',
    'echo "run drush cr"',
  ]) {
    assert.equal(callsDrush(command), false, command)
  }
})

test('Codex: drush on a Drush 15 site is denied with the dr form', () => {
  const cwd = projectWith(lock('11.5.1', '15.0.0'))
  const ran = run('codex', { tool_name: 'Bash', tool_input: { command: 'vendor/bin/drush cr' }, cwd })

  assert.equal(ran.status, 0)
  const out = JSON.parse(ran.stdout)
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny')
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /vendor\/bin\/dr <command>/)
})

test('Antigravity: drush on a Drush 15 site is denied', () => {
  const cwd = projectWith(lock('12.0.1', '15.0.0'))
  const ran = run('antigravity', {
    toolCall: { id: 't1', name: 'run_command', args: { CommandLine: 'ddev drush deploy' } },
    cwd,
  })

  assert.equal(ran.status, 0)
  assert.equal(JSON.parse(ran.stdout).decision, 'deny')
})

test('drush on a Drush 13 site, dr on any site, and other folders run', () => {
  const drush13 = projectWith(lock('11.4.15', '13.8.1'))
  const drush15 = projectWith(lock('12.0.1', '15.0.0'))
  const plain = mkdtempSync(join(tmpdir(), 'drupal-hook-'))

  for (const [cwd, command] of [
    [drush13, 'vendor/bin/drush cr'],
    [drush15, 'vendor/bin/dr cache:rebuild'],
    [drush15, 'composer require drush/drush:^15'],
    [plain, 'drush cr'],
  ]) {
    const ran = run('codex', { tool_name: 'Bash', tool_input: { command }, cwd })
    assert.equal(ran.status, 0)
    assert.equal(ran.stdout, '', `${cwd}: ${command}`)
  }
})

test('unreadable input lets the call through', () => {
  const ran = spawnSync(process.execPath, ['--no-warnings', HOOK, '--agent', 'codex'], {
    input: 'not json',
    encoding: 'utf8',
  })

  assert.equal(ran.status, 0)
  assert.equal(ran.stdout, '')
})

test('a contrib checkout needs a Drupal extension type and a drupal.org remote', () => {
  const module = JSON.stringify({ name: 'drupal/example', type: 'drupal-module' })
  const ssh = '[remote "origin"]\n\turl = git@git.drupal.org:project/example.git\n'
  const https = '[remote "origin"]\n\turl = https://git.drupalcode.org/project/example.git\n'
  const fork = '[remote "example-3512345"]\n\turl = git@git.drupal.org:issue/example-3512345.git\n'
  const github = '[remote "origin"]\n\turl = git@github.com:acme/example.git\n'

  assert.equal(isContribCheckout(module, ssh), true)
  assert.equal(isContribCheckout(module, https), true)
  assert.equal(isContribCheckout(module, github + fork), true)
  assert.equal(isContribCheckout(module, github), false)
  assert.equal(isContribCheckout(module, ''), false)
  assert.equal(isContribCheckout(JSON.stringify({ type: 'project' }), ssh), false)
  assert.equal(isContribCheckout('not json', ssh), false)
})
