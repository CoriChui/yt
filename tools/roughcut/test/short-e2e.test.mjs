// End to end: a long build and a Short build in one video folder, through the yt command only. Building the
// Short must not change one byte or one modification time of anything the long build made.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { plainStyle } from '../../motion/test/helpers/styles.mjs'

import { expandHome, loadConfig } from '../../core/lib/project.mjs'
import { cutStampOf } from '../lib/stamp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const dtd = expandHome(loadConfig(null).config.fcpxml.dtd.file, homedir())
const has = bin => ['--version', '-version', '-v'].some(f => spawnSync(bin, [f]).status === 0)
const canValidate = existsSync(dtd) && has('xmllint')
const skip = (!has('ffmpeg') && 'no ffmpeg') || (!canValidate && 'no DTD or xmllint (run ./install)')

// every file under dir, as { relative path: [sha256, mtimeMs] }, leaving out the folders in skipDirs
function snapshot(dir, skipDirs = []) {
  const out = {}
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) { if (!skipDirs.includes(p)) walk(p) } else out[relative(dir, p)] = [createHash('sha256').update(readFileSync(p)).digest('hex'), statSync(p).mtimeMs]
    }
  }
  walk(dir)
  return out
}
const filesUnder = (dir) => Object.keys(snapshot(dir)).map((f) => join(dir, f))

test('a Short build next to the long build changes none of the long video files', { skip, timeout: 300000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-short-e2e-'))
  const base = join(dir, 'Movies')
  const out = join(base, 'tiny')
  mkdirSync(join(dir, 'raw'))
  const clip = join(dir, 'raw', 'clip.mp4') // a Short plays only original recordings (under paths.raw)
  const ff = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip])
  assert.equal(ff.status, 0, String(ff.stderr))
  const video = { slug: 'tiny', title: 'Tiny', pitch: { id: 'p' }, paths: { outputBase: base }, shorts: { style: plainStyle() } }
  writeFileSync(join(dir, 'video.json'), JSON.stringify(video))
  const longRaw = { name: 'Tiny cut', fps: 30, width: 320, height: 180, media: { A: clip }, beats: [
    { label: 'Hook', src: 'A', in: 0, dur: 2 }, { label: 'Fail', src: 'A', in: 2, dur: 2 }, { label: 'Win', src: 'A', in: 4, dur: 2 },
  ] }
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(longRaw))
  mkdirSync(join(dir, 'shorts', 'demo'), { recursive: true })
  writeFileSync(join(dir, 'shorts/demo/cut.json'), JSON.stringify({ name: 'Demo', fps: 30, width: 1080, height: 1920, media: { A: clip },
    short: { from: '../../cut.json', fromStamp: cutStampOf({ raw: longRaw, file: join(dir, 'cut.json'), root: dir }) },
    beats: [
      { label: 'Hook', src: 'A', in: 0.5, dur: 1.5, hookEnd: true, voice: 'It worked on the first try.', from: { beat: 1, label: 'Hook' }, frame: { mode: 'crop', crop: [108, 0, 102, 180] } },
      { label: 'Win', src: 'A', in: 4, dur: 2, from: { beat: 3, label: 'Win' }, frame: { mode: 'crop', crop: [108, 0, 102, 180] } },
    ] }))
  const cut = (...a) => {
    const r = spawnSync(process.execPath, [yt, 'cut', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
    return { ...r, all: r.stdout + r.stderr }
  }

  // 1. the long video: its timeline and its preview
  let r = cut('timeline')
  assert.equal(r.status, 0, r.all)
  r = cut('preview')
  assert.equal(r.status, 0, r.all)
  // then the long video gets a voice file that does not exist (an untimed voice stops the long build itself): if the
  // Short ever borrowed it, the Short's build would stop on it or its path would show up in the Short's files
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ ...video, voice: { file: 'voice/long.wav' } }))
  const shortsOut = join(out, 'shorts')
  const before = snapshot(out, [shortsOut])
  const longNext = join(base, 'next-import.lua')
  const nextBefore = [readFileSync(longNext, 'utf8'), statSync(longNext).mtimeMs]

  // 2. the Short: lint, timeline, preview
  r = cut('lint', 'shorts/demo/cut.json')
  assert.equal(r.status, 0, r.all)
  assert.doesNotMatch(r.all, /needs frame/)
  r = cut('timeline', 'shorts/demo/cut.json')
  assert.equal(r.status, 0, r.all)
  r = cut('preview', 'shorts/demo/cut.json')
  assert.equal(r.status, 0, r.all)

  assert.deepEqual(snapshot(out, [shortsOut]), before, 'the long video files are byte for byte and time for time the same')
  assert.deepEqual([readFileSync(longNext, 'utf8'), statSync(longNext).mtimeMs], nextBefore)
  assert.ok(existsSync(join(base, 'next-import-short-demo.lua')))
  assert.ok(!existsSync(join(base, 'next-import-cut.lua')))
  const demo = join(out, 'shorts', 'demo')
  assert.ok(existsSync(join(demo, 'cut.fcpxml')))
  const pv = join(demo, 'preview', 'cut.mp4')
  assert.ok(existsSync(pv))
  const p = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', pv], { encoding: 'utf8' })
  assert.equal(p.stdout.trim(), '1080,1920')
  for (const f of filesUnder(demo)) {
    if (/\.(mp4|mov|wav|png|jpe?g)$/i.test(f)) continue
    assert.doesNotMatch(readFileSync(f, 'utf8'), /voice\/long\.wav/, `${f.split(sep).slice(-3).join('/')} names the long voice`)
  }
})
