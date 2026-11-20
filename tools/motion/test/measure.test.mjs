import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { findBlinks, findEvents, formatReport, frameStats, heroFill, largestEmpty, makeGrid, measureVideo, textLines, whereIs } from '../lib/measure.mjs'
import { ffFixture } from '../../core/test/ff-fixture.mjs'

const W = 320
const H = 180
const grid = makeGrid(W, H)
const paper = () => new Uint8Array(W * H).fill(240)
const rect = (g, x0, y0, w, h, v = 20) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) g[y * W + x] = v; return g }
// a letter-like shape: a hollow box (fill about 0.4)
const letter = (g, x, y, h) => { rect(g, x, y, Math.round(h * 0.7), h); const t = Math.max(2, Math.round(h * 0.18)); rect(g, x + t, y + t, Math.round(h * 0.7) - 2 * t, h - 2 * t, 240) }

test('frameStats: backdrop, ink share, change against the frame before, ink near the edge', () => {
  const a = paper()
  const b = rect(paper(), 0, 0, 100, 90) // top-left quarter-ish block touching two edges
  const s = frameStats(b, W, H, a, grid, 10)
  assert.equal(s.bg, 242)
  assert.ok(Math.abs(s.ink - (100 * 90) / (W * H)) < 1e-9)
  assert.ok(s.change > 10)
  assert.ok(s.edge.top > 0.3 && s.edge.left > 0.3)
  assert.equal(s.edge.bottom, 0)
  assert.equal(frameStats(a, W, H, a, grid, 10).ink, 0)
})

const series = (list) => list.map(([mean, ink, contrast = 200]) => ({ mean, ink, contrast, change: 0, edge: {} }))

test('a blink: a few frames that leave a steady picture and come back', () => {
  const steady = [180, 0.1]
  const f = series([...Array(5).fill(steady), [180, 0], [180, 0], ...Array(5).fill(steady)])
  const b = findBlinks(f)
  assert.equal(b.length, 1)
  assert.deepEqual([b[0].from, b[0].to, b[0].kind], [5, 6, 'ink'])
  const g = series([...Array(5).fill(steady), [120, 0.1], ...Array(5).fill(steady)])
  assert.equal(findBlinks(g)[0].kind, 'brightness')
})

test('a cut to another steady picture is not a blink, and neither is a long change', () => {
  const f = series([...Array(5).fill([180, 0.1]), ...Array(5).fill([60, 0.3])])
  assert.equal(findBlinks(f).length, 0)
  const g = series([...Array(4).fill([180, 0.1]), ...Array(6).fill([120, 0.1]), ...Array(4).fill([180, 0.1])])
  assert.equal(findBlinks(g).length, 0)
})

test('blank end, blank middle, muddy frames', () => {
  const full = [200, 0.1, 200]
  const f = series([...Array(8).fill(full), ...Array(6).fill([200, 0, 200]), ...Array(5).fill(full), ...Array(6).fill([200, 0.1, 40]), ...Array(4).fill(full), [240, 0, 0], [240, 0, 0]])
  const ev = findEvents(f, 30)
  assert.deepEqual(ev.blank, [[8, 13]])
  assert.deepEqual(ev.blankEnd, [29, 30])
  assert.deepEqual(ev.muddy, [[19, 24]])
  assert.equal(ev.blinks.length, 0)
})

test('a blank run of up to 4 frames in the middle is a blink, not a separate blank', () => {
  const full = [200, 0.1, 200]
  const ev = findEvents(series([...Array(6).fill(full), ...Array(3).fill([200, 0, 200]), ...Array(6).fill(full)]), 30)
  assert.equal(ev.blinks.length, 1)
  assert.deepEqual(ev.blank, [])
})

test('a shot that is blank all through has no blank-end flag (nothing to compare with)', () => {
  const ev = findEvents(series(Array(10).fill([240, 0, 0])), 30)
  assert.equal(ev.blankEnd, null)
})

test('largestEmpty finds the empty band and says where it is', () => {
  const g = paper()
  rect(g, 0, 108, W, 72) // ink in the lower 40%
  const s = frameStats(g, W, H, null, grid, 10)
  const e = largestEmpty(s.cells, grid)
  assert.ok(e.frac > 0.55 && e.frac < 0.62, String(e.frac))
  assert.equal(whereIs(e, grid), 'a band at the top')
})

test('heroFill: the biggest cluster and the whole content box', () => {
  const g = paper()
  rect(g, 40, 30, 160, 100) // the hero
  rect(g, 280, 150, 20, 10) // a small mark far away
  const s = frameStats(g, W, H, null, grid, 10)
  const h = heroFill(s.cells, grid)
  assert.ok(h.hero.frac > 0.25 && h.hero.frac < 0.4, String(h.hero.frac))
  assert.ok(h.content.frac > h.hero.frac)
})

test('textLines: a line of letter-shaped marks gives its glyph height; a solid box is not text', () => {
  const g = paper()
  for (let i = 0; i < 6; i++) letter(g, 20 + i * 30, 40, 24)
  for (let i = 0; i < 4; i++) letter(g, 20 + i * 20, 120, 12)
  rect(g, 230, 100, 60, 60)
  const lines = textLines(g, W, H, 242)
  assert.deepEqual(lines.map((l) => [l.glyph, l.count]), [[24, 6], [12, 4]])
})

const font = '/System/Library/Fonts/Helvetica.ttc'
test('a real shot: the blink, the blank end and the text height are found', { skip: !fs.existsSync(font) }, async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-measure-'))
  const f = path.join(d, 'shot.mp4')
  const hero = "drawbox=x=100:y=120:w=440:h=150:color=black:t=fill:enable='lt(t,1.8)*not(between(t,0.9,1.0))'"
  const text = `drawtext=fontfile=${font}:text='HELLO':x=120:y=40:fontsize=60:fontcolor=black:enable='lt(t,1.8)'`
  ffFixture(['-f', 'lavfi', '-i', 'color=c=white:s=640x360:r=30:d=2', '-vf', `${hero},${text}`, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '12', f])
  const r = await measureVideo(f, { width: 640 })
  assert.equal(r.frames, 60)
  assert.equal(r.events.blinks.length, 1)
  assert.ok(Math.abs(r.events.blinks[0].from / 30 - 0.9) < 0.05)
  assert.equal(r.events.blankEnd?.[1], 59)
  const full = r.samples.find((s) => s.i === r.fullest)
  assert.equal(full.lines.length, 1)
  assert.ok(full.lines[0].glyph >= 38 && full.lines[0].glyph <= 48, String(full.lines[0].glyph))
  const text2 = formatReport(r).join('\n')
  assert.match(text2, /^FLAG blink {7}0\.9\d to 1\.\d+ s/m)
  assert.match(text2, /^FLAG blank end/m)
  const yt = fileURLToPath(new URL('../../yt/yt.mjs', import.meta.url))
  const cli = spawnSync(process.execPath, [yt, 'motion', 'measure', f, '--width', '640'], { encoding: 'utf8' })
  assert.equal(cli.status, 0, cli.stderr)
  assert.match(cli.stdout, /FLAG blink/)
  const json = JSON.parse(spawnSync(process.execPath, [yt, 'motion', 'measure', f, '--json'], { encoding: 'utf8' }).stdout)
  assert.equal(json.frames, 60)
  assert.equal(spawnSync(process.execPath, [yt, 'motion', 'measure'], { encoding: 'utf8' }).status, 1)
})
