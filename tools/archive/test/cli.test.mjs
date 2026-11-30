import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { main } from '../archive.mjs'
import { memoryBucket, world } from './lib/fake.mjs'

function setup(t) {
  const w = world(t)
  w.out('OBS 1.mp4'); w.out('preview/p.mp4'); w.out('take.mp4')
  fs.writeFileSync(path.join(w.root, 'video.json'), JSON.stringify({ slug: 'my-vid', title: 'T', pitch: { id: 'probe0' }, paths: { output: w.output, outputBase: w.base } }))
  w.ship()
  const said = []
  const bucket = memoryBucket(w.home)
  const env = { ...process.env, YT_PROJECT: w.root, YT_RENDER_LOCK: path.join(w.home, 'lock'), YT_HEAVY_LOCK: path.join(w.home, 'slots') }
  return Object.assign(w, { said, bucket, video: () => JSON.parse(fs.readFileSync(path.join(w.root, 'video.json'), 'utf8')), yt: (args, o) => main(args, { cwd: w.root, env, home: w.home, bucket, log: (m) => said.push(m), recording: () => false, ...o }) })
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
  assert.ok(w.has('take.mp4') && w.has('preview/p.mp4') && !w.has('OBS 1.mp4'))
  assert.equal(await w.yt(['restore']), 0)
  assert.ok(w.has('OBS 1.mp4'))
  w.out('OBS 1.mp4', 'another')
  assert.equal(await w.yt(['restore']), 1)
  assert.equal(await w.yt(['status']), 0)
  assert.equal(await w.yt(['status', '--all']), 0)
})

test('wrong words and paths are refused', async (t) => {
  const w = setup(t)
  for (const a of [[], ['nuke'], ['plan', '--nope'], ['plan', '--keep'], ['clean', '--yes', '--unshipped'], ['push', 'x']]) await assert.rejects(w.yt(a), (e) => e.exit === 2)
  await assert.rejects(w.yt(['plan', '--keep', '../other']), /inside the output folder/)
  await assert.rejects(w.yt(['plan', '--keep', 'none.mp4']), /nothing at none.mp4/)
  await assert.rejects(w.yt(['plan', '--rebuildable', w.output]), /inside the output folder/)
  await assert.rejects(w.yt(['plan', '--keep-short', '../x']), /not a Short's name/)
  assert.equal(w.video().archive, undefined)
  await assert.rejects(w.yt(['push'], { recording: () => true }), /recording/)
})
