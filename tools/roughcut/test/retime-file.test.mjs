// The retimed clip is reused by name, so the name must follow the recording: its path, size and change time.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { speedFile } from '../lib/retime.mjs'

test('the retimed clip gets a new name when its recording changes or the key points at another file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-retime-'))
  const a = path.join(dir, 'a.mp4')
  const b = path.join(dir, 'b.mp4')
  fs.writeFileSync(a, 'one')
  fs.writeFileSync(b, 'one')
  const beat = { scene: 'S', src: 'A', inSec: 0, durSec: 2, speed: 1.5 }
  const first = speedFile(dir, beat, a)
  assert.equal(speedFile(dir, beat, a), first)
  assert.notEqual(speedFile(dir, beat, b), first)
  fs.writeFileSync(a, 'one, longer')
  assert.notEqual(speedFile(dir, beat, a), first)
})
