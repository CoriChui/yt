import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { main } from '../archive.mjs'
import { memoryBucket, world } from './lib/fake.mjs'

const PART = `preview/parts/${'a'.repeat(16)}.mov`

function setup(t) {
  const w = world(t)
  w.out('OBS 1.mp4'); w.out(PART); w.out('take.mp4')
  fs.writeFileSync(path.join(w.root, 'video.json'), JSON.stringify({ slug: 'my-vid', title: 'T', pitch: { id: 'probe0' }, paths: { output: w.output, outputBase: w.base } }))
  w.ship()
  const said = []
  const bucket = memoryBucket(w.home)
  const env = { ...process.env, YT_PROJECT: w.root, YT_RENDER_LOCK: path.join(w.home, 'lock'), YT_HEAVY_LOCK: path.join(w.home, 'slots') }
  return Object.assign(w, { said, bucket, video: () => JSON.parse(fs.readFileSync(path.join(w.root, 'video.json'), 'utf8')), yt: (args, o) => main(args, { cwd: w.root, env, home: w.home, bucket, log: (m) => said.push(m), recording: () => false, guards: { isBusy: () => null, opened: () => null }, ...o }) })
}

test('plan stores what it is told, then the rest runs', async (t) => {
  const w = setup(t)
  assert.equal(await w.yt(['plan', '--keep', path.join(w.output, 'take.mp4'), '--keep', 'preview/']), 0)
  assert.equal(await w.yt(['plan', '--keep', 'take.mp4']), 0)
  assert.deepEqual(w.video().archive, { keep: ['take.mp4', 'preview'] })
  assert.match(w.said.at(-1), /kept on disk: {2}2 files/)
  assert.equal(await w.yt(['push']), 0)
  await assert.rejects(w.yt(['clean']), (e) => e.exit === 2 && /owner's words/.test(e.message))
  assert.equal(await w.yt(['clean', '--yes', 'yes, clean it']), 0)
  assert.ok(w.has('take.mp4') && w.has(PART) && !w.has('OBS 1.mp4'))
  assert.equal(await w.yt(['restore']), 0)
  assert.ok(w.has('OBS 1.mp4'))
  w.out('OBS 1.mp4', 'another')
  assert.equal(await w.yt(['restore']), 1)
  assert.equal(await w.yt(['status']), 0)
  assert.equal(await w.yt(['status', '--all']), 0)
})

test('wrong words and paths are refused', async (t) => {
  const w = setup(t)
  for (const a of [[], ['nuke'], ['constructor'], ['toString'], ['__proto__'], ['plan', 'constructor'], ['push', '--replace'], ['plan', '--rebuildable', 'x'], ['plan', '--nope'], ['plan', '--keep'], ['clean', '--yes', '--unshipped'], ['push', 'x']]) await assert.rejects(w.yt(a), (e) => e.exit === 2)
  await assert.rejects(w.yt(['plan', '--keep', '../other']), /inside the output folder/)
  await assert.rejects(w.yt(['plan', '--keep', 'none.mp4']), /nothing at none.mp4/)
  await assert.rejects(w.yt(['plan', '--keep', w.output]), /inside the output folder/)
  await assert.rejects(w.yt(['push', '--replace', '../x']), /inside the output folder/)
  await assert.rejects(w.yt(['plan', '--keep-short', '../x']), /not a Short's name/)
  assert.equal(w.video().archive, undefined)
  await assert.rejects(w.yt(['push'], { recording: () => true }), /recording/)
})

test('replace and outside take paths as a person writes them', async (t) => {
  const w = setup(t)
  await w.yt(['plan']); await w.yt(['push'])
  w.out('take.mp4', 'newer')
  await w.yt(['plan'])
  await assert.rejects(w.yt(['push']), /something else/)
  assert.equal(await w.yt(['push', '--replace', './take.mp4']), 0)
  w.home_('Music/s.wav', 'x')
  const mk = w.key('archive/manifest.json')
  const m = JSON.parse(w.bucket.objects.get(mk).toString())
  for (const p of ['Music/a.wav', 'Music/b.wav']) { w.bucket.objects.set(p, Buffer.from('x')); m.files[p] = { size: 1, md5: '9dd4e461268c8034f5c8564e155c67a6', pushedAt: 'x' } }
  fs.writeFileSync(path.join(w.output, 'archive/manifest.json'), JSON.stringify(m))
  await w.yt(['restore', '--outside', '~/Music/a.wav', '--outside', path.join(w.home, 'Music/b.wav')])
  assert.ok(fs.existsSync(path.join(w.home, 'Music/a.wav')) && fs.existsSync(path.join(w.home, 'Music/b.wav')))
})

test('no plan is made while a recording runs, status still answers', async (t) => {
  const w = setup(t)
  await assert.rejects(w.yt(['plan'], { recording: () => true }), /a recording is running/)
  assert.equal(await w.yt(['status'], { recording: () => true }), 0)
})

test('plan --finals and --everything set and clear finals only in video.json', async (t) => {
  const w = setup(t)
  assert.equal(await w.yt(['plan', '--finals']), 0)
  assert.deepEqual(w.video().archive, { finalsOnly: true })
  assert.match(w.said.at(-1), /finals only/)
  await assert.rejects(w.yt(['plan', '--finals', '--everything']), (e) => e.exit === 2)
  assert.equal(await w.yt(['plan', '--everything']), 0)
  assert.deepEqual(w.video().archive, {})
})
