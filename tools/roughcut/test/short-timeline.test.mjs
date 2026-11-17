// yt cut timeline --focus with a Short render: every beat plays its own piece of the one render, from the beat's start.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { expandHome, loadConfig } from '../../core/lib/project.mjs'
import { ffFixture } from '../../core/test/ff-fixture.mjs'
import { runTimeline } from '../build-timeline.mjs'

const has = (bin) => ['-version', '--version', '-v'].some((f) => spawnSync(bin, [f]).status === 0)
const dtd = expandHome(loadConfig(null).config.fcpxml.dtd.file)
const skip = (!has('ffmpeg') && 'no ffmpeg') || ((!fs.existsSync(dtd) || !has('xmllint')) && 'no DTD or xmllint (run ./install)')

test('a beat given { file, inSec } plays that file from inSec; a plain file still plays from 0', { skip, timeout: 120000 }, () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-short-tl-')))
  const root = path.join(dir, 'video')
  const movies = path.join(dir, 'Movies')
  fs.mkdirSync(root)
  fs.mkdirSync(movies)
  const clip = path.join(dir, 'clip.mp4')
  const render = path.join(dir, 'short.mp4')
  ffFixture(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=12', '-pix_fmt', 'yuv420p', clip])
  ffFixture(['-f', 'lavfi', '-i', 'color=c=0x302020:s=320x180:r=30:d=8', '-pix_fmt', 'yuv420p', render])
  const raw = { name: 'Short tl', fps: 30, width: 320, height: 180, media: { A: clip }, beats: [
    { label: 'One', src: 'A', in: 1, dur: 2, fx: { target: 'X' } },
    { label: 'Two', placeholder: 3 },
  ] }
  const file = path.join(root, 'cut.json')
  fs.writeFileSync(file, JSON.stringify(raw))
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: movies } }))
  const log = console.log
  console.log = () => {}
  let res
  try {
    res = runTimeline({ root, config: loadConfig(root).config, file, raw }, { gaps: true, focus: { 'focus-0': { file: render, inSec: 0 }, 'focus-1': { file: render, inSec: 4.2 } } })
  } finally {
    console.log = log
  }
  const xml = fs.readFileSync(res.fcpxml, 'utf8')
  const clips = [...xml.matchAll(/<asset-clip [^>]*name="(One|Two)" [^>]*start="([^"]+)" duration="([^"]+)"/g)].map((m) => [m[1], m[2], m[3]])
  assert.deepEqual(clips, [['One', '0s', '60/30s'], ['Two', '126/30s', '90/30s']])
})

test('shortRender: a current render of the Short shot gives every beat its piece from the beat\'s start; a stale one gives none', async () => {
  const { shortRender } = await import('../lib/short-render.mjs')
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-short-render-')))
  const sdir = path.join(dir, 'shorts', 's')
  const out = path.join(dir, 'out')
  fs.mkdirSync(path.join(out, 'motion'), { recursive: true })
  fs.mkdirSync(sdir, { recursive: true })
  fs.writeFileSync(path.join(sdir, 'motion.json'), JSON.stringify({ cut: 'cut.json', shots: [{ name: 'short', composition: 'Short', props: { beats: {} } }] }))
  const render = path.join(out, 'motion', 'short.draft.mp4')
  fs.writeFileSync(render, 'x')
  fs.writeFileSync(`${render}.key`, 'K1')
  const raw = { fps: 30, beats: [{ src: 'A', in: 0, dur: 2 }, { placeholder: 1.5 }, { src: 'A', in: 5, dur: 1 }] }
  const ctx = { config: { short: { name: 's' }, paths: { output: out }, timeline: { fps: 30 } }, root: dir, file: path.join(sdir, 'cut.json'), raw }
  const cur = shortRender(ctx, { keysOf: () => ({ short: { draft: 'K1', final: 'F' } }) })
  assert.deepEqual(cur.focus, { 'focus-0': { file: render, inSec: 0 }, 'focus-1': { file: render, inSec: 2 }, 'focus-2': { file: render, inSec: 3.5 } })
  const old = shortRender(ctx, { keysOf: () => ({ short: { draft: 'K2', final: 'F' } }) })
  assert.equal(old.focus, null)
  assert.equal(old.stale, true)
  assert.equal(shortRender({ ...ctx, config: { ...ctx.config, short: undefined } }), null)
})
