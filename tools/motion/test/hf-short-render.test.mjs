// A real render of a fixture Short through yt motion render: the one Short shot of shorts/s/motion.json is filled with
// the Short's timing and its beats' vertical renders, renders once at the portrait draft size, and shows each beat in
// its own time: beat 1's hero panel under its type, beat 2's counter and bar on the bare backdrop.
// Skipped when ffmpeg or the HyperFrames engine is missing.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { listConfig } from '../../core/lib/short.mjs'
import { focusDir, focusFile } from '../../roughcut/focus.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { checkEngine } from '../lib/hf.mjs'
import { plainStyle } from './helpers/styles.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const RENDER = path.join(here, '..', 'render.mjs')
const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const engine = haveFfmpeg ? checkEngine() : { ok: false, problems: ['ffmpeg is not installed'] }
const skip = engine.ok ? false : `HyperFrames engine not ready: ${engine.problems.join('; ')}`

const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })
const ff = (args) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-threads', '6', ...args], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr) }
const probe = (file) => {
  const j = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file], { encoding: 'utf8' }).stdout)
  return { width: j.streams[0].width, height: j.streams[0].height, sec: Number(j.format.duration) }
}
// the mean RGB of a box of one frame, in render pixels
const meanAt = (file, t, [x, y, w, h]) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=${w}:${h}:${x}:${y},scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'])
  return [...r.stdout]
}
const near = (a, hex, tol = 14) => [1, 3, 5].every((k, i) => Math.abs(a[i] - parseInt(hex.slice(k, k + 2), 16)) <= tol)

test('a fixture Short renders once and shows each beat in its own time', { skip, timeout: 600000 }, () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-hf-short-')))
  made.push(dir)
  const style = plainStyle()
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'video-out') }, timeline: { fps: 30, width: 1920, height: 1080 }, shorts: { style } }))
  const sdir = path.join(dir, 'shorts', 's')
  fs.mkdirSync(sdir, { recursive: true })
  const clip = path.join(dir, 'clip.mp4')
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=3', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', clip])
  const cut = { name: 'S', fps: 30, width: 1080, height: 1920, media: { A: clip }, beats: [
    { label: 'One', src: 'A', in: 0, dur: 2, frame: { mode: 'crop', crop: [656, 0, 608, 1080] } },
    { label: 'Two', placeholder: 2 },
  ] }
  fs.writeFileSync(path.join(sdir, 'cut.json'), JSON.stringify(cut))
  // beat 1's vertical render where yt cut focus puts it: a bright test card, so the hero panel is easy to tell apart
  const { config } = loadConfig(dir)
  const scfg = listConfig(config, { root: dir, file: path.join(sdir, 'cut.json') })
  const vertical = focusFile(focusDir(scfg), readCut(cut, { config: scfg }).beats[0])
  fs.mkdirSync(path.dirname(vertical), { recursive: true })
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30:d=2', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', vertical])
  const beats = { 1: { hero: 'under', type: [{ text: 'IT BOOTS', at: 0 }] }, 2: { counter: { to: 42, at: 0.2, fill: 'bar' } } }
  const list = path.join(sdir, 'motion.json')
  fs.writeFileSync(list, JSON.stringify({ cut: 'cut.json', out: path.join(dir, 'out'), shots: [{ name: 'short', composition: 'Short', engine: 'hyperframes', props: { beats } }] }))
  const res = spawnSync(process.execPath, [RENDER, list], { encoding: 'utf8', env: { ...process.env, YT_RENDER_LOCK_HELD: '1' } })
  assert.equal(res.status, 0, res.stderr || res.stdout)
  const out = path.join(dir, 'out', 'short.draft.mp4')
  const p = probe(out)
  assert.deepEqual([p.width, p.height], [540, 960])
  assert.ok(Math.abs(p.sec - 4) < 0.1, `4 s long (${p.sec})`)
  // render pixels are half the 1080x1920 design: the under panel is x 68 to 886 from y 470, so its middle is about 238,430
  const panel = [200, 380, 80, 80]
  assert.ok(!near(meanAt(out, 1, panel), style.backdrop.centre, 30), 'beat 1 shows its hero panel')
  assert.ok(near(meanAt(out, 3, [20, 900, 40, 40]), style.backdrop.edge, 20), 'beat 2 keeps the bare backdrop at the bottom edge')
  // stills for a look: 0, 0.5 s and the middle of each beat
  const stills = path.join(os.tmpdir(), 'yt-short-render')
  fs.mkdirSync(stills, { recursive: true })
  for (const t of [0, 0.5, 1, 3]) ff(['-ss', String(t), '-i', out, '-frames:v', '1', path.join(stills, `t${t}.png`)])
})
