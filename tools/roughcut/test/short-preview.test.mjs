// A Short's preview plays the Short render (the picture that ships) with its captions, and has no debug label.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { preview } from '../preview.mjs'

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg'

function project() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-short-prev-')))
  const root = path.join(dir, 'video')
  fs.mkdirSync(root)
  const clip = path.join(dir, 'clip.mp4')
  fs.writeFileSync(clip, 'x')
  const shortRender = path.join(dir, 'short.mp4')
  fs.writeFileSync(shortRender, 'x')
  const raw = { name: 'S', fps: 30, width: 180, height: 320, media: { A: clip }, beats: [{ label: 'One', src: 'A', in: 0, dur: 2 }, { label: 'Two', src: 'A', in: 4, dur: 3 }] }
  const file = path.join(root, 'cut.json')
  fs.writeFileSync(file, JSON.stringify(raw))
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') } }))
  const config = loadConfig(root).config
  return { dir, root, file, raw, config, shortRender }
}

test('a Short preview reads the Short render from each beat start, with captions and no debug label', { skip }, () => {
  const p = project()
  const calls = []
  const focus = { 'focus-0': { file: p.shortRender, inSec: 0 }, 'focus-1': { file: p.shortRender, inSec: 2 } }
  const overlay = path.join(p.dir, 'ov.mov')
  fs.writeFileSync(overlay, 'x')
  preview({ root: p.root, config: p.config, file: p.file, raw: p.raw }, { voiceless: true, musicBed: false, libraryCues: false, short: { shot: { name: 'short' }, file: p.shortRender, stale: false, focus }, captions: { file: overlay }, run: (a) => calls.push(a) })
  const parts = calls.filter((a) => a.includes('-filter_complex') && a.includes('pcm_s16le'))
  assert.equal(parts.length, 2)
  assert.deepEqual(parts.map((a) => a[a.indexOf('-ss') + 1]), ['0', '2'])
  assert.ok(parts.every((a) => a[a.indexOf(p.shortRender) - 1] === '-i'), 'every part reads the Short render')
  for (const a of parts) {
    const g = a[a.indexOf('-filter_complex') + 1]
    assert.ok(!a.includes(path.join(p.dir, 'clip.mp4')), 'the beat own clip is not read')
    assert.ok(!/drawtext/.test(g), 'no debug beat label')
    assert.match(g, /overlay=/)
    assert.ok(a.includes(overlay))
  }
})

test('a Short render that is missing or not current is refused with the command that makes it', { skip }, () => {
  const p = project()
  const ctx = { root: p.root, config: p.config, file: p.file, raw: p.raw }
  const base = { voiceless: true, musicBed: false, libraryCues: false, run: () => {} }
  assert.throws(() => preview(ctx, { ...base, short: { shot: { name: 'short' }, list: '/m/motion.json', file: null, stale: true, focus: null } }), /not made yet; run yt motion render \/m\/motion\.json/)
  assert.throws(() => preview(ctx, { ...base, short: { shot: { name: 'short' }, list: '/m/motion.json', file: '/x.mp4', stale: true, focus: null } }), /not current; run yt motion render/)
})

test('the preview stamp says whether the Short preview carries captions, so QA can flag one made without', { skip }, async () => {
  const { readStamp } = await import('../lib/stamp.mjs')
  const p = project()
  const focus = { 'focus-0': { file: p.shortRender, inSec: 0 }, 'focus-1': { file: p.shortRender, inSec: 2 } }
  const short = { shot: { name: 'short' }, file: p.shortRender, stale: false, focus }
  const base = { voiceless: true, musicBed: false, libraryCues: false, short, run: () => {} }
  const ov = path.join(p.dir, 'ov.mov')
  fs.writeFileSync(ov, 'x')
  const without = path.join(p.dir, 'without.mp4')
  preview({ root: p.root, config: p.config, file: p.file, raw: p.raw }, { ...base, captions: null, out: without })
  assert.equal(readStamp(without).shortCaptions, false)
  const withCap = path.join(p.dir, 'with.mp4')
  preview({ root: p.root, config: p.config, file: p.file, raw: p.raw }, { ...base, captions: { file: ov }, out: withCap })
  assert.equal(readStamp(withCap).shortCaptions, true)
})

test('a Short preview plays an unmuted ownSound beat\'s own file under the render', { skip }, async () => {
  const { ffFixture } = await import('../../core/test/ff-fixture.mjs')
  const p = project()
  const clip = path.join(p.dir, 'clip.mp4')
  fs.rmSync(clip)
  ffFixture(['-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=30:d=8', '-f', 'lavfi', '-i', 'sine=f=440:d=8', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip])
  const focus = { 'focus-0': { file: p.shortRender, inSec: 0 }, 'focus-1': { file: p.shortRender, inSec: 2 } }
  const part = (raw) => {
    const calls = []
    preview({ root: p.root, config: p.config, file: p.file, raw }, { voiceless: true, musicBed: false, libraryCues: false, short: { shot: { name: 'short' }, file: p.shortRender, stale: false, focus }, captions: null, out: path.join(p.dir, `o-${Math.random()}.mp4`), run: (a) => calls.push(a) })
    return calls.filter((a) => a.includes('-filter_complex') && a.includes('pcm_s16le'))
  }
  const [one, two] = part({ ...p.raw, beats: [p.raw.beats[0], { ...p.raw.beats[1], ownSound: true, speed: 1.5 }] })
  assert.ok(!one.includes(clip))
  const at = two.indexOf(clip)
  assert.deepEqual(two.slice(at - 5, at), ['-ss', '4', '-t', '3', '-i'])
  assert.match(two[two.indexOf('-filter_complex') + 1], /\[1:a\]asetpts=PTS-STARTPTS,atempo=1\.5000/)
  const muted = part({ ...p.raw, beats: [p.raw.beats[0], { ...p.raw.beats[1], ownSound: true, mute: true }] })
  assert.ok(muted.every((a) => !a.includes(clip)))
})
