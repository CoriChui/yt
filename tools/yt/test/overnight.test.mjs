// skills/overnight/scripts/night.py: the night's state on disk.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const NIGHT = join(FOUNDATION_ROOT, 'skills', 'overnight', 'scripts', 'night.py')
const run = (...a) => spawnSync('python3', ['-I', NIGHT, ...a], { encoding: 'utf8' })
function night() {
  const d = mkdtempSync(join(tmpdir(), 'yt-night-'))
  assert.equal(run('init', d, '--beats', '1,2,17b', '--stop', '07:00', '--cap', '40').status, 0)
  return { d, state: () => JSON.parse(readFileSync(join(d, 'state.json'), 'utf8')), put: (f) => (writeFileSync(join(d, f), 'x'), join(d, f)) }
}

test('a night is made once, with every beat', () => {
  const n = night()
  assert.deepEqual(Object.keys(n.state().beats), ['1', '2', '17b'])
  assert.notEqual(run('init', n.d, '--beats', '1', '--stop', '07:00', '--cap', '1').status, 0)
})

test('a beat moves, an unknown beat or step does not, and a pass needs the frame file that was checked', () => {
  const n = night()
  assert.equal(run('set', n.d, '2', 'shot', 'done').status, 0)
  assert.equal(n.state().beats[2].shot.state, 'done')
  assert.notEqual(run('set', n.d, '99', 'shot', 'done').status, 0)
  assert.notEqual(run('set', n.d, '2', 'banana', 'done').status, 0)
  assert.notEqual(run('set', n.d, '2', 'look', 'pass').status, 0)
  assert.equal(run('set', n.d, '2', 'look', 'pass', '--file', n.put('f.jpg')).status, 0)
})

test('a stand-in needs its reason, can\'t pass look and is listed as not real', () => {
  const n = night()
  assert.notEqual(run('set', n.d, '2', 'shot', 'standin').status, 0)
  assert.equal(run('set', n.d, '2', 'shot', 'standin', '--why', 'scripted run').status, 0)
  assert.notEqual(run('set', n.d, '2', 'look', 'pass', '--file', n.put('f.jpg')).status, 0)
  assert.match(run('status', n.d).stdout, /^2 +NOT REAL/m)
})

test('a pick is logged with its undo, and what the owner must do is its own list', () => {
  const n = night()
  assert.notEqual(run('pick', n.d, 'which look?', 'B').status, 0)
  assert.equal(run('pick', n.d, 'which look?', 'B', '--why', 'reads faster', '--undo', 'use A').status, 0)
  assert.match(readFileSync(join(n.d, 'picks.md'), 'utf8'), /use A/)
  run('skip', n.d, 'the upload', '--why', 'owner only')
  assert.match(readFileSync(join(n.d, 'left-for-owner.md'), 'utf8'), /the upload/)
})

test('the check: ok, then a stuck file, then a stall, then simpler and placeholder after tries', () => {
  const n = night()
  assert.match(run('tick', n.d).stdout, /OK/)
  const f = n.put('out.mp4')
  run('watch', n.d, 'r', f)
  utimesSync(f, 1, 1)
  const t = run('tick', n.d)
  assert.equal(t.status, 2)
  assert.match(t.stdout, /STUCK FILE r/)
  run('unwatch', n.d, 'r')
  for (let i = 0; i < 2; i++) run('set', n.d, '1', 'shot', 'failed', '--why', 'x')
  assert.match(run('tick', n.d).stdout, /SIMPLER beat 1/)
  run('set', n.d, '1', 'shot', 'failed', '--why', 'x')
  assert.match(run('tick', n.d).stdout, /PLACEHOLDER beat 1/)
  writeFileSync(join(n.d, 'state.json'), JSON.stringify({ ...n.state(), progressAt: 1 }))
  assert.match(run('tick', n.d).stdout, /STALLED/)
  run('finish', n.d)
  assert.match(run('tick', n.d).stdout, /FINISHED/)
})
