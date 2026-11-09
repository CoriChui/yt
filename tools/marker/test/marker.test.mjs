import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { ObsError } from '../../obs/lib/obs.mjs'
import { resolveTool } from '../../yt/lib/dispatch.mjs'
import { addMarker, readMarkers, undoMarker } from '../lib/log.mjs'

const tmp = () => join(mkdtempSync(join(tmpdir(), 'yt-marker-')), 'markers.jsonl')
const lines = file => readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l))
let t = 0
const now = () => new Date(Date.UTC(2026, 10, 9, 10, 0, t++))

test('creates a chapter and logs it', async () => {
  const file = tmp()
  const sent = []
  const m = await addMarker(file, 'matched step two', { chapter: async name => { sent.push(name) }, now })
  assert.deepEqual(sent, ['matched step two'])
  assert.equal(m.id, 'k-1')
  const [entry] = readMarkers(readFileSync(file, 'utf8'))
  assert.deepEqual({ id: entry.id, name: entry.name, chapter: entry.chapter }, { id: 'k-1', name: 'matched step two', chapter: true })
  assert.ok(!Number.isNaN(Date.parse(entry.at)))
})

test('still logs when OBS is not recording, and says so', async () => {
  const file = tmp()
  const m = await addMarker(file, 'first pass', { chapter: async () => { throw new ObsError('CreateRecordChapter failed: recording is not active') }, now })
  assert.equal(m.chapter, false)
  const [entry] = readMarkers(readFileSync(file, 'utf8'))
  assert.equal(entry.chapter, false)
  assert.match(entry.error, /not active/)
})

test('undo voids the last live marker, and the one before on a second undo', async () => {
  const file = tmp()
  const chapter = async () => {}
  for (const n of ['one', 'two', 'three']) await addMarker(file, n, { chapter, now })
  assert.equal((await undoMarker(file, { now })).id, 'k-3')
  assert.equal((await undoMarker(file, { now })).id, 'k-2')
  assert.deepEqual(readMarkers(readFileSync(file, 'utf8')).map(m => m.name), ['one'])
  assert.equal((await addMarker(file, 'four', { chapter, now })).id, 'k-4', 'ids are never reused')
})

test('undo with nothing to undo returns null and appends nothing', async () => {
  const file = tmp()
  assert.equal(await undoMarker(file, { now }), null)
  assert.equal(existsSync(file), false)
  await addMarker(file, 'one', { chapter: async () => {}, now })
  await undoMarker(file, { now })
  const before = readFileSync(file, 'utf8')
  assert.equal(await undoMarker(file, { now }), null)
  assert.equal(readFileSync(file, 'utf8'), before)
})

test('readMarkers skips voided ids and lines it cannot read', () => {
  const text = [
    JSON.stringify({ id: 'k-1', at: '2026-11-09T10:00:00.000Z', name: 'a', chapter: true }),
    'not json',
    JSON.stringify({ id: 'k-2', at: '2026-11-09T10:01:00.000Z', name: 'b', chapter: false, error: 'x' }),
    JSON.stringify({ at: '2026-11-09T10:02:00.000Z', void: 'k-1' }),
  ].join('\n')
  assert.deepEqual(readMarkers(text).map(m => m.id), ['k-2'])
})

test('two markers made at the same time get different ids, even when the chapter call is slow', async () => {
  const file = tmp()
  const slow = () => new Promise(r => setTimeout(r, 30))
  const [a, b] = await Promise.all([
    addMarker(file, 'owner one', { chapter: slow, now, source: 'owner' }),
    addMarker(file, 'stall', { chapter: slow, now, source: 'watchdog' }),
  ])
  assert.notEqual(a.id, b.id)
  const live = readMarkers(readFileSync(file, 'utf8'))
  assert.deepEqual(live.map(m => [m.name, m.source, m.chapter]).sort(), [['owner one', 'owner', true], ['stall', 'watchdog', true]])
})

test('undo skips watchdog markers and voids the newest owner marker', async () => {
  const file = tmp()
  const chapter = async () => {}
  await addMarker(file, 'mine', { chapter, now, source: 'owner' })
  await addMarker(file, 'capture stalled', { chapter, now, source: 'watchdog' })
  const undone = await undoMarker(file, { now })
  assert.equal(undone.name, 'mine')
  assert.deepEqual(readMarkers(readFileSync(file, 'utf8')).map(m => m.name), ['capture stalled'], 'the watchdog marker still counts')
  assert.equal(await undoMarker(file, { now }), null, 'only a watchdog marker is left: nothing to undo')
})

const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
function video() {
  const dir = mkdtempSync(join(tmpdir(), 'yt-marker-cli-'))
  // port 9 is closed: nothing here talks to the real OBS
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, obs: { url: 'ws://127.0.0.1:9', timeoutMs: 2000 }, paths: { output: join(dir, 'out') } }))
  return dir
}
const run = (dir, ...args) => spawnSync(process.execPath, [yt, 'marker', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })

test('yt marker is a registered tool and needs a name', () => {
  assert.deepEqual(resolveTool('marker'), { entry: 'marker/marker.mjs' })
  const r = run(video())
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage: yt marker <name> \| yt marker undo/)
})

test('yt marker with OBS out of reach logs the marker, says so, and prints the undo command', () => {
  const dir = video()
  const r = run(dir, 'first', 'test')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /marker k-1 "first test" logged, but OBS has no chapter for it: /)
  assert.match(r.stderr + r.stdout, /Undo: yt marker undo/)
  const [entry] = lines(join(dir, 'out', 'state', 'markers.jsonl'))
  assert.equal(entry.name, 'first test')
  assert.equal(entry.source, 'owner')
  const u = run(dir, 'undo')
  assert.equal(u.status, 0)
  assert.match(u.stdout, /voided marker k-1 "first test"/)
  const again = run(dir, 'undo')
  assert.equal(again.status, 1)
  assert.match(again.stderr, /no marker to undo/)
})

test('a marker whose chapter result was never written says the chapter is unknown, not that OBS was not recording', async () => {
  const { markerMoments } = await import('../../moments/lib/find.mjs')
  const text = JSON.stringify({ id: 'k-1', at: '2026-11-10T10:00:00.000Z', name: 'crash mid-call', source: 'owner' }) + '\n'
  const [m] = readMarkers(text)
  assert.equal(m.chapter, null)
  assert.match(markerMoments([m])[0].text, /crash mid-call \(OBS chapter unknown\)/)
})
