// End to end: QA on a Short whose preview is shorter than its beats (a preview left over from an earlier, shorter cut)
// finishes and says so. On the gta6 Shorts (2026-11-25) it spun forever at 100% CPU with nothing printed: the in-beat
// jump check never got past the last frame of the preview. The run has its own time limit, so a hang fails here in
// a minute instead of blocking the suite.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { plainStyle } from '../../motion/test/helpers/styles.mjs'

import { cutStampOf } from '../lib/stamp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
// the cut tool itself, not the yt launcher: a time limit on the launcher would leave a hung QA running as an orphan
const cutTool = join(here, '..', 'cut.mjs')
const skip = spawnSync('ffmpeg', ['-version']).status === 0 ? false : 'no ffmpeg'
const QA_LIMIT_MS = 60000

test('QA on a Short with a preview shorter than its beats finishes and flags the length', { skip, timeout: 180000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-short-qa-short-'))
  const base = join(dir, 'Movies')
  mkdirSync(join(dir, 'raw'))
  const clip = join(dir, 'raw', 'clip.mp4')
  const ff = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=8', '-f', 'lavfi', '-i', 'sine=f=440:d=8', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip])
  assert.equal(ff.status, 0, String(ff.stderr))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'tiny', title: 'Tiny', pitch: { id: 'p' }, paths: { outputBase: base }, shorts: { style: plainStyle() } }))
  const longRaw = { name: 'Tiny cut', fps: 30, width: 320, height: 180, media: { A: clip }, beats: [
    { label: 'Hook', src: 'A', in: 0, dur: 4 }, { label: 'Win', src: 'A', in: 4, dur: 4 },
  ] }
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(longRaw))
  mkdirSync(join(dir, 'shorts', 'demo'), { recursive: true })
  const crop = { mode: 'crop', crop: [108, 0, 102, 180] }
  writeFileSync(join(dir, 'shorts/demo/cut.json'), JSON.stringify({ name: 'Demo', fps: 30, width: 1080, height: 1920, media: { A: clip },
    short: { from: '../../cut.json', fromStamp: cutStampOf({ raw: longRaw, file: join(dir, 'cut.json'), root: dir }) },
    beats: [
      { label: 'Hook', src: 'A', in: 0, dur: 3, hookEnd: true, from: { beat: 1, label: 'Hook' }, frame: crop },
      { label: 'Win', src: 'A', in: 4, dur: 4, from: { beat: 2, label: 'Win' }, frame: crop },
    ] }))
  const cut = (args, opts = {}) => {
    const r = spawnSync(process.execPath, [cutTool, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' }, ...opts })
    return { ...r, all: `${r.stdout}${r.stderr}` }
  }
  let r = cut(['preview', 'shorts/demo/cut.json'])
  assert.equal(r.status, 0, r.all)
  const pv = join(base, 'tiny', 'shorts', 'demo', 'preview', 'cut.mp4')
  assert.ok(existsSync(pv), r.all)

  // the preview of an earlier cut: the same stamp, but it stops 2 s into the 4 s second beat
  const full = `${pv}.full.mp4`
  copyFileSync(pv, full)
  const cutDown = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', full, '-t', '5', '-c', 'copy', pv])
  assert.equal(cutDown.status, 0, String(cutDown.stderr))

  r = cut(['qa', 'shorts/demo/cut.json', '--draft'], { timeout: QA_LIMIT_MS, killSignal: 'SIGKILL' })
  assert.equal(r.signal, null, `yt cut qa did not finish within ${QA_LIMIT_MS / 1000} s:\n${r.all}`)
  const report = JSON.parse(readFileSync(join(base, 'tiny', 'shorts', 'demo', 'qa', 'cut-qa.json'), 'utf8'))
  assert.ok(report.flags.some((f) => f.rule === 'length'), r.all)
})
