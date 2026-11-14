// The booth plays a preview with no voice track: it refuses a voiced one, and a stale one, with the command to make it.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { PREVIEW_CLOCK, cutStampOf, writeStamp } from '../../roughcut/lib/stamp.mjs'
import { FIX, voicelessPreview } from '../lib/booth-preview.mjs'

function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-booth-prev-')))
  const root = path.join(dir, 'video')
  fs.mkdirSync(path.join(dir, 'out', 'preview'), { recursive: true })
  fs.mkdirSync(root)
  const config = { paths: { output: path.join(dir, 'out') } }
  const file = path.join(root, 'cut.json')
  const raw = { name: 't', beats: [{ label: 'A', placeholder: 2, voice: 'Hello.' }] }
  fs.writeFileSync(file, JSON.stringify(raw))
  const prev = (name, { stampOf = raw, clock = PREVIEW_CLOCK, voiceless = false } = {}) => {
    const f = path.join(config.paths.output, 'preview', name)
    fs.writeFileSync(f, 'x')
    writeStamp(f, cutStampOf({ raw: stampOf, file, root }), { cut: file, clock, voiceless })
    return f
  }
  return { dir, root, config, file, raw, prev, ctx: { root, config, file, raw } }
}

test('a current preview made with --no-voice is the one the booth plays', () => {
  const f = folder()
  const made = f.prev('cut-novoice.mp4', { voiceless: true })
  assert.equal(voicelessPreview(f.ctx), made)
  fs.rmSync(f.dir, { recursive: true })
})

test('a preview with a voice track is refused, with the command to make one without', () => {
  const f = folder()
  f.prev('cut.mp4')
  assert.throws(() => voicelessPreview(f.ctx), (e) => e.message.includes('has a voice track') && e.message.includes(FIX))
  fs.rmSync(f.dir, { recursive: true })
})

test('no preview at all is refused with the same command', () => {
  const f = folder()
  assert.throws(() => voicelessPreview(f.ctx), (e) => e.message.includes('no preview') && e.message.includes('yt cut preview --no-voice'))
  fs.rmSync(f.dir, { recursive: true })
})

test('a stale voiceless preview (the cut changed since) is refused', () => {
  const f = folder()
  f.prev('cut-novoice.mp4', { voiceless: true, stampOf: { name: 't', beats: [{ label: 'A', placeholder: 3, voice: 'Hello.' }] } })
  assert.throws(() => voicelessPreview(f.ctx), (e) => /different cut list/.test(e.message) && e.message.includes(FIX))
  fs.rmSync(f.dir, { recursive: true })
})

test('a file named -novoice that was not made voiceless (renamed by hand) is refused', () => {
  const f = folder()
  f.prev('cut-novoice.mp4', { voiceless: false })
  assert.throws(() => voicelessPreview(f.ctx), /not marked as made without a voice track/)
  fs.rmSync(f.dir, { recursive: true })
})

test('a voiceless preview on the old clock is refused', () => {
  const f = folder()
  f.prev('cut-novoice.mp4', { voiceless: true, clock: null })
  assert.throws(() => voicelessPreview(f.ctx), /old clock/)
  fs.rmSync(f.dir, { recursive: true })
})
