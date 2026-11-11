// preview() (yt cut preview <cut.json>) refuses while OBS records, before any ffmpeg call.
// The recording state is a fake state file in a temp output folder, never the real OBS.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { preview } from '../preview.mjs'

function ctx(recording) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-prev-guard-')))
  const out = path.join(dir, 'out')
  fs.mkdirSync(path.join(out, 'state'), { recursive: true })
  if (recording) fs.writeFileSync(path.join(out, 'state', 'recording.json'), '{}')
  const raw = { name: 'G', fps: 30, width: 320, height: 180, media: {}, beats: [{ scene: 'S01', label: 'One', placeholder: 2 }] }
  return { root: dir, file: path.join(dir, 'cut.json'), raw, config: { paths: { output: out, outputBase: dir }, look: {} } }
}

test('preview refuses while OBS records and never calls ffmpeg', () => {
  let calls = 0
  assert.throws(() => preview(ctx(true), { run: () => { calls++; return { status: 0 } } }), /OBS is recording; this makes pictures and sound with ffmpeg and would make the recording stutter\. Run it after yt rec stop\./)
  assert.equal(calls, 0)
})
