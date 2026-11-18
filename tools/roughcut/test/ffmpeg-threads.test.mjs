// Every ffmpeg call the timeline step makes that writes a file carries -threads 6 before its output.
// A fake ffmpeg and ffprobe on PATH record the arguments; no real encode runs.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { captionOverlay } from '../lib/captions.mjs'
import { bakeClipSound } from '../lib/clip-sound.mjs'
import { renderBed } from '../lib/music.mjs'
import { renderSpeed } from '../lib/retime.mjs'
import { backdropFile } from '../lib/slate.mjs'
import { capThreads } from '../../core/lib/ffthreads.mjs'

function shim() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-ffthreads-')))
  const log = path.join(dir, 'calls.jsonl')
  fs.writeFileSync(path.join(dir, 'ffmpeg'), `#!/bin/sh\nnode -e 'const a=process.argv.slice(1);require("fs").appendFileSync(process.env.FF_LOG,JSON.stringify(a)+"\\n");require("fs").writeFileSync(a[a.length-1],"x")' -- "$@"\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(dir, 'ffprobe'), '#!/bin/sh\necho 30/1\n', { mode: 0o755 })
  return { dir, log }
}
function withShim(fn) {
  const s = shim()
  const old = { PATH: process.env.PATH, FF_LOG: process.env.FF_LOG }
  process.env.PATH = `${s.dir}${path.delimiter}${old.PATH}`
  process.env.FF_LOG = s.log
  try { fn(s) } finally { process.env.PATH = old.PATH; if (old.FF_LOG === undefined) delete process.env.FF_LOG; else process.env.FF_LOG = old.FF_LOG }
  return fs.existsSync(s.log) ? fs.readFileSync(s.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []
}
const carries = (args) => { const i = args.indexOf('-threads'); return i >= 0 && args[i + 1] === '6' && i + 2 === args.length - 1 }

test('capThreads goes just before the output file', () => {
  assert.deepEqual(capThreads(['-y', '-i', 'a', 'out.wav']), ['-y', '-i', 'a', '-threads', '6', 'out.wav'])
})

test('the music bed, the retime, the clip sound, the captions and the slate backdrop ffmpeg calls carry -threads 6', () => {
  const calls = withShim(({ dir }) => {
    const src = path.join(dir, 'src.mp4')
    fs.writeFileSync(src, 'x')
    renderBed([{ src: 'A', inSec: 0, durSec: 1, startSec: 0 }], { A: src }, 2, path.join(dir, 'bed.wav'), [[{ t: 0, db: 0 }]])
    renderSpeed({ scene: 'S', inSec: 0, durSec: 1, speed: 2, src: 'A' }, src, path.join(dir, 'speed'))
    bakeClipSound({ file: src, inSec: 0, durSec: 1, points: [], outDir: path.join(dir, 'bake'), where: 'beat 1' })
    fs.writeFileSync(path.join(dir, 'c.srt'), '1\n00:00:00,000 --> 00:00:01,000\nhi\n')
    captionOverlay(path.join(dir, 'c.srt'), 1, { style: 's', width: 320, height: 180, fps: 30 }, path.join(dir, 'c.mov'))
    backdropFile(path.join(dir, 'backdrop'), {}, 320, 180)
  })
  assert.ok(calls.length >= 4, `saw ${calls.length} ffmpeg calls`)
  for (const c of calls) assert.ok(carries(c), `-threads 6 before the output in: ${c.slice(-5).join(' ')}`)
})
