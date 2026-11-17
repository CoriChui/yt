// End to end: a 4K recording reframed into a Short, through the yt command only. One follow beat (the hook, with a
// voice line and a type line) and one crop beat; the Short shot renders once and the timeline plays it beat by beat.
// The Shorts QA rules pass on it, and nothing the long video made changes.
// Skipped when ffmpeg or the HyperFrames engine is missing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { checkEngine } from '../../motion/lib/hf.mjs'
import { plainStyle } from '../../motion/test/helpers/styles.mjs'
import { cutStampOf } from '../lib/stamp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const engine = haveFfmpeg ? checkEngine() : { ok: false, problems: ['ffmpeg is not installed'] }
const skip = engine.ok ? false : `HyperFrames engine not ready: ${engine.problems.join('; ')}`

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
const mp4sUnder = (dir) => Object.keys(snapshot(dir)).filter((f) => f.endsWith('.mp4')).map((f) => join(dir, f))
const size = (file) => spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim()

test('a 4K recording reframed into a Short: lint, focus, render, timeline, preview and QA', { skip, timeout: 900000 }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'yt-reframe-e2e-')))
  try {
    const base = join(dir, 'Movies')
    const out = join(base, 'reframe')
    mkdirSync(join(dir, 'raw'))
    const clip = join(dir, 'raw', 'clip.mp4')
    // the timer text sits where the fake OCR says it is: x 0.42 to 0.58, y 0.45 to 0.5 of the frame
    const ff = spawnSync('ffmpeg', ['-v', 'error', '-y', '-threads', '6', '-f', 'lavfi', '-i', 'testsrc2=size=3840x2160:rate=30:duration=4',
      '-vf', "drawtext=text='TIMER 10':x=w*0.42:y=h*0.45:fontsize=96:fontcolor=white:box=1:boxcolor=black",
      '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', clip])
    assert.equal(ff.status, 0, String(ff.stderr))
    const video = { slug: 'reframe', title: 'Reframe', pitch: { id: 'abcdef12' }, paths: { outputBase: base }, shorts: { style: plainStyle() } }
    writeFileSync(join(dir, 'video.json'), JSON.stringify(video))
    const longRaw = { name: 'Reframe cut', fps: 30, width: 3840, height: 2160, media: { A: clip }, beats: [
      { label: 'Hook', src: 'A', in: 0, dur: 2 }, { label: 'Win', src: 'A', in: 2, dur: 2 },
    ] }
    writeFileSync(join(dir, 'cut.json'), JSON.stringify(longRaw))
    const sdir = join(dir, 'shorts', 'demo')
    mkdirSync(sdir, { recursive: true })
    writeFileSync(join(sdir, 'cut.json'), JSON.stringify({ name: 'Demo', fps: 30, width: 1080, height: 1920, media: { A: clip },
      short: { from: '../../cut.json', fromStamp: cutStampOf({ raw: longRaw, file: join(dir, 'cut.json'), root: dir }) },
      beats: [
        { label: 'Hook', src: 'A', in: 0, dur: 2, hookEnd: true, voice: 'The timer stopped at ten.', emphasis: 'ten', from: { beat: 1, label: 'Hook' }, frame: { mode: 'follow' }, fx: { target: 'TIMER' } },
        { label: 'Win', src: 'A', in: 2, dur: 2, from: { beat: 2, label: 'Win' }, frame: { mode: 'crop', crop: [1312, 0, 1216, 2160] } },
      ] }))
    writeFileSync(join(sdir, 'motion.json'), JSON.stringify({ cut: 'cut.json', shots: [{ name: 'short', composition: 'Short', engine: 'hyperframes',
      props: { beats: { 1: { hero: 'under', type: [{ text: 'TIMER', at: 0 }] }, 2: { hero: 'full' } } } }] }))
    const env = { ...process.env, YT_PROJECT: '', YT_RENDER_LOCK_HELD: '1', YT_OCR_BIN: join(here, 'fixtures', 'fake-ocr.mjs'), FAKE_OCR_TEXT: 'TIMER 10', FAKE_OCR_BOX: '0.42,0.45,0.16,0.05' }
    const yts = (...a) => {
      const r = spawnSync(process.execPath, [yt, ...a], { cwd: dir, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 })
      return { ...r, all: r.stdout + r.stderr }
    }
    const list = 'shorts/demo/cut.json'

    // the long video first, so its files can be compared after the Short
    let r = yts('cut', 'timeline')
    assert.equal(r.status, 0, r.all)
    const shortsOut = join(out, 'shorts')
    const before = snapshot(out, [shortsOut])

    r = yts('cut', 'lint', list)
    assert.equal(r.status, 0, r.all)
    assert.doesNotMatch(r.all, /needs frame/)

    r = yts('cut', 'focus', list)
    assert.equal(r.status, 0, r.all)
    const demo = join(out, 'shorts', 'demo')
    // the vertical renders sit at the top of focus/ (focus/src/ holds the cut source clips, at their own size)
    const drafts = readdirSync(join(demo, 'focus')).filter((f) => f.endsWith('.mp4')).map((f) => join(demo, 'focus', f))
    assert.ok(drafts.length >= 2, `a vertical render per footage beat (${drafts.length})`)
    for (const f of drafts) assert.equal(size(f), '540,960', `${relative(demo, f)} is a portrait draft`)

    r = yts('motion', 'render', 'shorts/demo/motion.json')
    assert.equal(r.status, 0, r.all)
    const render = join(demo, 'motion', 'short.draft.mp4')
    assert.equal(size(render), '540,960', `${r.all}\n${mp4sUnder(out).map((f) => relative(out, f)).join('\n')}`)

    r = yts('cut', 'timeline', list, '--focus')
    assert.equal(r.status, 0, r.all)
    assert.match(r.all, /the Short plays .*short\.draft\.mp4, one clip a beat/)
    const xml = readFileSync(join(demo, 'cut.fcpxml'), 'utf8')
    assert.match(xml, /short\.draft\.mp4/)
    assert.doesNotMatch(xml, /raw\/clip\.mp4/, 'no beat plays the raw clip')

    r = yts('cut', 'preview', list, '--focus')
    assert.equal(r.status, 0, r.all)
    const pv = mp4sUnder(join(demo, 'preview'))
    assert.ok(pv.length >= 1, 'a preview')
    for (const f of pv) assert.equal(size(f), '1080,1920')

    r = yts('cut', 'qa', list)
    const report = join(demo, 'qa', 'cut-qa.json')
    assert.ok(existsSync(report), r.all)
    const flags = JSON.parse(readFileSync(report, 'utf8')).flags
    for (const rule of ['shorts-safe-zone', 'shorts-crop-scale', 'shorts-text-size', 'shorts-edge-text', 'shorts-white-flash']) {
      assert.deepEqual(flags.filter((f) => f.rule === rule).map((f) => f.evidence), [], `no ${rule}`)
    }
    const voice = flags.filter((f) => f.rule === 'shorts-voice-start')
    assert.deepEqual(voice.map((f) => [f.severity, f.evidence]), [['warn', 'no voice yet']])

    assert.deepEqual(snapshot(out, [shortsOut]), before, 'the long video files are byte for byte and time for time the same')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
