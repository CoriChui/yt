// yt packaging glance: which image each thumbnail candidate has, the competitor thumbnails, the strip it renders, and the
// image hashes that make a changed picture stale.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { competitors, glanceStatus, thumbnailImages } from '../lib/glance.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const FIX = join(here, 'fixtures', 'glance')
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const SAMPLE_VIDEO = join(here, '..', '..', '..', 'sample', 'video.json')

const run = (dir, ...args) => spawnSync(process.execPath, [yt, 'packaging', 'glance', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
const size = (file) => spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file], { encoding: 'utf8' }).stdout.trim()

const THUMBS = [
  { idea: 'the sketch one', moment: 'planned:a', words: 'A', sketch: 'packaging/sketches/one.png', frame: 'capture/frame.png' },
  { idea: 'the frame one', moment: 'planned:b', words: 'B', frame: 'capture/frame.png' },
  { idea: 'an old file: sketch packaging/sketches/one.png, still capture/frame.png', moment: 'planned:c', words: 'C' },
]

function folder(t, { thumbnails = THUMBS, outliers = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'yt glance '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  copyFileSync(SAMPLE_VIDEO, join(root, 'video.json'))
  mkdirSync(join(root, 'packaging', 'sketches'), { recursive: true })
  mkdirSync(join(root, 'capture'), { recursive: true })
  copyFileSync(join(FIX, 'sketch.png'), join(root, 'packaging', 'sketches', 'one.png'))
  copyFileSync(join(FIX, 'frame.png'), join(root, 'capture', 'frame.png'))
  if (outliers) cpSync(join(FIX, 'outliers'), join(root, 'hook', 'outliers'), { recursive: true })
  const doc = { titles: [], thumbnails, pick: null }
  writeFileSync(join(root, 'packaging', 'candidates.json'), JSON.stringify(doc))
  return { root, doc }
}

test('each candidate gets its sketch, else its frame, else a path in its idea text; none is no image', (t) => {
  const { root } = folder(t, { thumbnails: [...THUMBS, { idea: 'planned, nothing filmed', moment: 'planned:d', words: '' }] })
  const doc = JSON.parse(readFileSync(join(root, 'packaging', 'candidates.json'), 'utf8'))
  const got = thumbnailImages(root, doc).map((i) => [i.id, i.from, i.rel])
  assert.deepEqual(got, [
    ['thumbnail-1', 'sketch', 'packaging/sketches/one.png'],
    ['thumbnail-2', 'frame', 'capture/frame.png'],
    ['thumbnail-3', 'idea', 'packaging/sketches/one.png'],
    ['thumbnail-4', null, null],
  ])
  const missing = thumbnailImages(root, { thumbnails: [{ idea: 'x', moment: 'planned:x', words: '', sketch: 'packaging/sketches/gone.png' }] })
  assert.match(missing[0].problem, /thumbnail-1: its sketch packaging\/sketches\/gone.png is not there/)
})

test('competitors come from the outliers thumbs, in outliers.json rank order; none says where it looked', (t) => {
  const { root } = folder(t)
  const c = competitors(root)
  assert.equal(c.from, join('hook', 'outliers'))
  assert.deepEqual(c.items.map((i) => [i.id, i.rank]), [['bbbbbbbbbbb', 1], ['aaaaaaaaaaa', 2]])
  const bare = folder(t, { outliers: false })
  const none = competitors(bare.root)
  assert.equal(none.from, null)
  assert.ok(none.looked.includes(join('hook', 'outliers')))
})

test('yt packaging glance renders the strip and the single files, records the hashes, and goes stale on a changed image', (t) => {
  const { root, doc } = folder(t)
  assert.equal(glanceStatus(root, doc).state, 'missing')
  assert.match(glanceStatus(root, doc).problems[0], /no packaging\/glance.json for the thumbnail images \(thumbnail-1, thumbnail-2, thumbnail-3\): run yt packaging glance/)
  let r = run(root, '--check')
  assert.equal(r.status, 1, r.stdout)
  r = run(root)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /thumbnail-1: packaging\/sketches\/one.png \(sketch\), image [0-9a-f]{16}/)
  assert.match(r.stdout, /thumbnail-3: packaging\/sketches\/one.png \(named in the idea text; write it in "sketch" or "frame"\)/)
  assert.match(r.stdout, /competitors: 2 thumbnails from hook\/outliers\/thumbs \(outliers.json ranks 1, 2\)/)
  assert.ok(existsSync(join(root, 'packaging', 'glance.png')))
  for (const k of [1, 2, 3]) assert.equal(size(join(root, 'packaging', 'glance', `thumbnail-${k}.png`)), '320x180')
  const [w, h] = size(join(root, 'packaging', 'glance.png')).split('x').map(Number)
  // four 320 px tiles a row, three rows of 202 px (180 and the label), then the 168x94 rows
  assert.ok(w >= 4 * 320 && h > 3 * 202, `${w}x${h}`)
  const rec = JSON.parse(readFileSync(join(root, 'packaging', 'glance.json'), 'utf8'))
  assert.deepEqual(rec.sizes, ['320x180', '168x94'])
  assert.deepEqual(rec.competitors, { from: join('hook', 'outliers'), ids: ['bbbbbbbbbbb', 'aaaaaaaaaaa'] })
  assert.equal(rec.thumbnails[1].hash.length, 16)
  assert.equal(glanceStatus(root, doc).state, 'fresh')
  assert.equal(run(root, '--check').status, 0)
  // a changed sketch makes it stale, naming the candidates that show it
  appendFileSync(join(root, 'packaging', 'sketches', 'one.png'), 'x')
  const s = glanceStatus(root, doc)
  assert.equal(s.state, 'stale')
  assert.match(s.problems[0], /the thumbnail images changed after the glance \(thumbnail-1, thumbnail-3\)/)
  assert.equal(run(root, '--check').status, 1)
})

test('with no competitors the strip shows ours alone and says so; a candidate with no image gets a grey tile', (t) => {
  const { root } = folder(t, { outliers: false, thumbnails: [THUMBS[0], { idea: 'not filmed yet', moment: 'planned:x', words: '' }] })
  const r = run(root)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /competitors: none found \(looked in hook\/outliers\/thumbs/)
  assert.match(r.stdout, /thumbnail-2: no image/)
  assert.ok(!existsSync(join(root, 'packaging', 'glance', 'thumbnail-2.png')))
})

test('no image at all needs no glance; a named image that is not there fails the render', (t) => {
  const { root } = folder(t, { thumbnails: [{ idea: 'planned', moment: 'planned:x', words: '' }] })
  const doc = JSON.parse(readFileSync(join(root, 'packaging', 'candidates.json'), 'utf8'))
  assert.deepEqual([glanceStatus(root, doc).state, glanceStatus(root, doc).problems], ['none', []])
  const bad = folder(t, { thumbnails: [{ idea: 'x', moment: 'planned:x', words: '', frame: 'capture/gone.png' }] })
  const r = run(bad.root)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /its frame capture\/gone.png is not there/)
})
