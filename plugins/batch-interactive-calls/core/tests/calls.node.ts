import assert from 'node:assert/strict'
import { test } from 'node:test'

import { THRESHOLD, WINDOW_MS, record, reminder, targets, type Seen } from '../calls.ts'

test('ssh, scp and rsync name the host they connect to', () => {
  assert.deepEqual(targets('ssh grey-havens uptime'), ['ssh:grey-havens'])
  assert.deepEqual(targets('ssh -p 2222 -i ~/.ssh/id root@Grey-Havens "df -h"'), ['ssh:grey-havens'])
  assert.deepEqual(targets('ssh -tt -oStrictHostKeyChecking=yes -l hw box.example.com'), ['ssh:box.example.com'])
  assert.deepEqual(targets('/usr/bin/ssh ssh://hw@box:2222 ls'), ['ssh:box'])
  assert.deepEqual(targets('scp -r ./dist hw@box:/srv/app'), ['ssh:box'])
  assert.deepEqual(targets('rsync -az --delete ./dist/ box:/srv/app/'), ['ssh:box'])
  assert.deepEqual(targets('rsync -a ./a/ ./b/'), [])
})

test('an ssh call that opens no new authenticated connection is not counted', () => {
  assert.deepEqual(targets('ssh -O check box'), [])
  assert.deepEqual(targets('ssh -G box'), [])
  assert.deepEqual(targets('ssh -o ControlMaster=auto -o ControlPath=~/.ssh/cm-%C box uptime'), [])
  assert.deepEqual(targets('ssh -S ~/.ssh/cm box uptime'), [])
  assert.deepEqual(targets('"$SCRATCH/sshm" box uptime'), [])
})

test('the 1Password CLI is found wherever the command line runs it', () => {
  assert.deepEqual(targets('op read "op://Private/Pulse/token"'), ['op'])
  assert.deepEqual(targets('curl -H "Authorization: Bearer $(op read op://v/i/f)" https://x/api'), ['op'])
  assert.deepEqual(targets('TOKEN=`op item get Pulse --fields token`; echo ok'), ['op'])
  assert.deepEqual(targets('A=$(op read op://v/a/b) && B=$(op read op://v/c/d)'), ['op', 'op'])
  assert.deepEqual(targets('op run --env-file .env -- ./deploy.sh'), ['op'])
  assert.deepEqual(targets('op --version; op completion zsh'), [])
})

test('sudo counts unless it cannot prompt', () => {
  assert.deepEqual(targets('sudo systemctl reload nginx'), ['sudo'])
  assert.deepEqual(targets('cd /etc && sudo -u www-data ls; sudo nginx -t'), ['sudo', 'sudo'])
  assert.deepEqual(targets('sudo -n true'), [])
  assert.deepEqual(targets('sudo -k'), [])
})

test('wrappers and assignments in front of a command are seen through', () => {
  assert.deepEqual(targets('LC_ALL=C timeout 30 ssh box uptime 2>&1 | head'), ['ssh:box'])
  assert.deepEqual(targets('env FOO=1 nohup ssh box ./job.sh &'), ['ssh:box'])
  assert.deepEqual(targets('(cd /tmp && ssh box ls)'), ['ssh:box'])
})

test('text that runs somewhere else, or nowhere, is not counted', () => {
  // The remote side's sudo is the remote side's business.
  assert.deepEqual(targets("ssh box 'sudo systemctl restart app; sudo journalctl -n 5'"), ['ssh:box'])
  const script = ["ssh box 'bash -s' <<'EOF'", 'sudo systemctl restart app', 'ssh other uptime', 'EOF', 'echo done'].join('\n')
  assert.deepEqual(targets(script), ['ssh:box'])
  assert.deepEqual(targets('echo "run ssh box or sudo later"  # ssh box'), [])
  assert.deepEqual(targets('grep -r "op read" . ; man ssh'), [])
  assert.deepEqual(targets('git commit -m "fix: ssh box; sudo make install"'), [])
})

test('commands after a here-document are still read', () => {
  const script = ['cat > note.txt <<EOF', 'sudo not-a-command', 'EOF', 'sudo nginx -t'].join('\n')
  assert.deepEqual(targets(script), ['sudo'])
})

test('unbalanced or odd input does not throw', () => {
  for (const command of ['ssh', 'ssh -p', "echo 'unterminated", 'echo "$(op read', 'cat <<EOF\nno end', '', ')))']) {
    assert.doesNotThrow(() => targets(command))
  }
})

test('the reminder is due at the threshold, once, and then starts over', () => {
  const seen: Seen = {}
  const due: string[][] = []
  for (let call = 0; call < THRESHOLD * 2; call += 1) due.push(record(seen, ['ssh:box'], call * 1000))

  assert.deepEqual(
    due.map(targets => targets.length),
    [0, 0, 0, 1, 0, 0, 0, 1],
  )
})

test('calls spread wider than the window never add up', () => {
  const seen: Seen = {}
  for (let call = 0; call < 10; call += 1) {
    assert.deepEqual(record(seen, ['op'], call * (WINDOW_MS / (THRESHOLD - 1))), [])
  }
})

test('targets are counted apart, and one command can reach the threshold alone', () => {
  const seen: Seen = {}
  assert.deepEqual(record(seen, ['ssh:a', 'ssh:b', 'op'], 0), [])
  assert.deepEqual(record(seen, ['ssh:a', 'ssh:b'], 1), [])
  assert.deepEqual(record(seen, ['ssh:a', 'sudo'], 2), [])
  assert.deepEqual(record(seen, ['ssh:a'], 3), ['ssh:a'])
  assert.deepEqual(record({}, ['op', 'op', 'op', 'op', 'op'], 0), ['op'])
})

test('a target left alone past the window is forgotten', () => {
  const seen: Seen = {}
  record(seen, ['ssh:a'], 0)
  record(seen, ['op'], WINDOW_MS + 1)

  assert.deepEqual(Object.keys(seen), ['op'])
})

test('the reminder names what was repeated and points at the skill', () => {
  const message = reminder('batch-interactive-calls', ['ssh:box', 'op'])

  assert.match(message, /^batch-interactive-calls: /)
  assert.match(message, /SSH to `box` and the 1Password CLI/)
  assert.match(message, /batch-interactive-calls skill/)
})
