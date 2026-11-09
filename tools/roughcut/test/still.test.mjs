import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { calibrate, measureStill, minWindowShare, readGray } from '../lib/still.mjs'
import { makeStillSet } from '../lib/still-set.mjs'

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const { config } = loadConfig(null)
const sp = config.qa.stillPicture
const dir = mkdtempSync(join(tmpdir(), 'yt-still-'))
const set = hasFfmpeg ? makeStillSet(dir) : []
const opts = { sec: sp.maxSec, level: config.qa.inBeat.changedLevel, contentLevel: sp.contentLevel, minContentShare: sp.minContentShare }
const rows = set.map(c => {
  const g = readGray(c.file, config.qa.inBeat)
  return { ...c, g, frame: minWindowShare(g, { ...opts, measure: 'frame' }), content: minWindowShare(g, { ...opts, measure: 'content' }) }
})
const skip = !hasFfmpeg && 'no ffmpeg'

test('the old whole-frame measure calls a moving sprite and a push-in card still (the episode-1 bug)', { skip }, () => {
  for (const name of ['moving-sprite.mp4', 'moving-sprite-slow.mp4', 'moving-pushin.mp4']) {
    const r = rows.find(x => x.name === name)
    assert.ok(r.frame <= 0.04, `${name}: ${(r.frame * 100).toFixed(2)}% of the frame changes, under the old 4%`)
  }
})

test('measured on what is on screen, every labelled clip is judged right at the configured limit', { skip }, () => {
  assert.equal(sp.measure, 'content')
  for (const r of rows) {
    const still = r.content <= sp.contentArea
    assert.equal(still ? 'still' : 'moving', r.label, `${r.name}: ${(r.content * 100).toFixed(2)}% of the content changes (limit ${(sp.contentArea * 100).toFixed(1)}%)`)
  }
  const cursor = rows.find(r => r.name === 'still-cursor.mp4')
  assert.ok(cursor.content > 0, 'the cursor blinks, so something changes, but too little to count')
})

test('measureStill gives a long still stretch for a held card and none for a moving sprite', { skip }, () => {
  const card = rows.find(r => r.name === 'still-card.mp4')
  const sprite = rows.find(r => r.name === 'moving-sprite.mp4')
  const cfg = config.qa
  assert.ok(measureStill(card.g, 0, card.g.count, cfg).sec > sp.maxSec)
  assert.equal(measureStill(sprite.g, 0, sprite.g.count, cfg).sec, 0)
  assert.ok(measureStill(sprite.g, 0, sprite.g.count, { ...cfg, stillPicture: { ...sp, measure: 'frame' } }).sec > sp.maxSec, 'the old measure is still there by name')
})

test('calibrate finds the range that separates still from moving, and the limit sits inside it', { skip }, () => {
  const c = calibrate(rows.map(({ name, label, frame, content }) => ({ name, label, frame, content })))
  assert.ok(c.content && c.content[0] < sp.contentArea && sp.contentArea < c.content[1], JSON.stringify(c.content))
  assert.ok(!(c.frame && c.frame[0] < 0.04 && 0.04 < c.frame[1]), 'the old 4% limit is outside the frame range')
  assert.equal(calibrate([{ name: 'a', label: 'still', content: 0.5, frame: 0.5 }, { name: 'b', label: 'moving', content: 0.1, frame: 0.1 }]).content, null, 'overlap: no limit separates them')
})

const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
test('yt cut calibrate-still reads a video folder\'s labels and prints the separating range', { skip }, () => {
  const root = mkdtempSync(join(tmpdir(), 'yt-calib-'))
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' } }))
  mkdirSync(join(root, 'qa'))
  writeFileSync(join(root, 'qa', 'still-labels.json'), JSON.stringify([
    { file: join(dir, 'moving-sprite.mp4'), label: 'moving' }, { file: join(dir, 'still-cursor.mp4'), label: 'still' },
  ]))
  const r = spawnSync(process.execPath, [yt, 'cut', 'calibrate-still'], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: root } })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /moving-sprite\.mp4\s+moving/)
  assert.match(r.stdout, /content: still at or below [\d.]+%, moving from [\d.]+%/)
  assert.match(r.stdout, /limit now [\d.]+%: inside/)
})

test('the calibration encodes video, so the hooks hold it back while OBS records', () => {
  const heavy = config.guard.heavyCommands.map(p => new RegExp(p))
  assert.ok(heavy.some(re => re.test('yt cut calibrate-still')))
})
