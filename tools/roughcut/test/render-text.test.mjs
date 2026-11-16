// The text of a portrait cut's vertical renders, per beat, read through the fake OCR.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { focusDir, focusFile } from '../focus.mjs'
import { readCut } from '../lib/cut.mjs'
import { renderTextByBeat } from '../lib/render-text.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const fake = path.join(here, 'fixtures', 'fake-ocr.mjs')
const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg'

test('render text is read from the render the timeline picks, cached, and null with no render', { skip, timeout: 120000 }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-render-text-')))
  const { config: base } = loadConfig(null)
  const config = { ...base, paths: { ...base.paths, output: path.join(dir, 'out'), cacheDir: path.join(dir, 'cache') }, timeline: { fps: 30, width: 1080, height: 1920 } }
  const raw = { fps: 30, width: 1080, height: 1920, media: { A: path.join(dir, 'src.mp4') }, beats: [
    { label: 'One', src: 'A', in: 0, dur: 2, frame: { mode: 'follow' }, fx: { target: 'TIMER' } },
    { label: 'Two', src: 'A', in: 2, dur: 2, frame: { mode: 'crop', crop: [0, 0, 180, 320] } },
    { label: 'Card', placeholder: 1 },
  ] }
  const cut = readCut(raw, { config })
  const render = focusFile(focusDir(config), cut.beats[0])
  fs.mkdirSync(path.dirname(render), { recursive: true })
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=540x960:rate=30:duration=2', '-pix_fmt', 'yuv420p', render]).status, 0)
  const was = [process.env.YT_OCR_BIN, process.env.FAKE_OCR_TEXT]
  process.env.YT_OCR_BIN = fake
  process.env.FAKE_OCR_TEXT = 'TIMER 10'
  try {
    let calls = 0
    const counting = async (...a) => { calls++; return (await import('../verify.mjs')).sampleText(...a) }
    const r = await renderTextByBeat({ config, raw, sample: counting })
    assert.match(r[1], /TIMER 10/)
    assert.equal(r[2], null)
    assert.equal(r[3], undefined)
    assert.ok(fs.existsSync(path.join(focusDir(config), 'render-ocr-cache.json')))
    // the second read comes from the cache: the fake OCR now says something else, the text stays
    process.env.FAKE_OCR_TEXT = 'OTHER'
    const again = await renderTextByBeat({ config, raw })
    assert.match(again[1], /TIMER 10/)
    assert.equal(calls, 1)
    // a landscape cut has no vertical renders
    assert.deepEqual(await renderTextByBeat({ config, raw: { ...raw, width: 1920, height: 1080, beats: [raw.beats[2]] } }), {})
  } finally {
    for (const [k, v] of [['YT_OCR_BIN', was[0]], ['FAKE_OCR_TEXT', was[1]]]) v === undefined ? delete process.env[k] : (process.env[k] = v)
  }
})
