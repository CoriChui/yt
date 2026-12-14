// A preview older than the cut is never read or shown as current: qa, strip, doctor and flow all use lib/preview-fresh.mjs.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { checkPreviewFresh } from '../../doctor/lib/checks.mjs'
import { PREVIEW_FIX, previewStateOf, staleLine, stalePreview } from '../lib/preview-fresh.mjs'
import { reviewCopy } from '../lib/short-strip.mjs'
import { PREVIEW_CLOCK, cutStampOf, writeStamp } from '../lib/stamp.mjs'

function folder(short = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-fresh-'))
  const dir = short ? path.join(root, 'shorts', 'demo') : root
  fs.mkdirSync(dir, { recursive: true })
  const out = path.join(root, 'out')
  fs.mkdirSync(path.join(out, 'preview'), { recursive: true })
  const file = path.join(dir, 'cut.json')
  const raw = { fps: 30, beats: [{ label: 'One', src: 'A', in: 0, dur: 3 }], media: { A: '/x/a.mp4' } }
  const write = (r) => fs.writeFileSync(file, JSON.stringify(r))
  write(raw)
  const config = { paths: { output: out }, timeline: { fps: 30 } }
  const preview = path.join(out, 'preview', 'cut-focus.mp4')
  fs.writeFileSync(preview, 'x')
  writeStamp(preview, cutStampOf({ raw, file, root }), { clock: PREVIEW_CLOCK, now: new Date(2026, 11, 14, 9, 5) })
  return { root, file, raw, write, config, preview }
}

test('a preview of this cut is fresh; after a cut change it is stale and says when it was built', () => {
  const f = folder()
  assert.equal(previewStateOf(f.root, f.config).state, 'fresh')
  assert.equal(staleLine(previewStateOf(f.root, f.config)), null)
  f.raw.beats[0].dur = 4
  f.write(f.raw)
  const p = previewStateOf(f.root, f.config)
  assert.equal(p.state, 'stale')
  assert.equal(staleLine(p), `preview is stale: cut-focus.mp4 was built 09:05 from an older cut; run ${PREVIEW_FIX}`)
  assert.equal(stalePreview(f.preview, 'abc').reason.includes(PREVIEW_FIX), true)
})

test('no preview, or no cut list, is not stale', () => {
  const f = folder()
  fs.rmSync(f.preview)
  assert.equal(previewStateOf(f.root, f.config).state, 'none')
  assert.equal(previewStateOf(os.tmpdir(), f.config).state, 'none')
})

test('doctor: stale is a warning naming the build time and the command; fresh and none are ok', () => {
  const f = folder()
  assert.equal(checkPreviewFresh(previewStateOf(f.root, f.config)).level, 'ok')
  assert.equal(checkPreviewFresh({ state: 'none' }).level, 'ok')
  f.raw.beats[0].dur = 4
  f.write(f.raw)
  const c = checkPreviewFresh(previewStateOf(f.root, f.config))
  assert.equal(c.level, 'warn')
  assert.match(c.detail, /built 09:05 from an older cut/)
  assert.equal(c.fix, PREVIEW_FIX)
})

test('yt cut review --copy on a Short refuses a preview made from another cut list', () => {
  const f = folder(true)
  const ctx = { root: f.root, file: f.file, config: f.config, raw: f.raw }
  assert.doesNotThrow(() => reviewCopy(ctx, { encode: () => {} }))
  f.raw.beats[0].dur = 4
  f.write(f.raw)
  assert.throws(() => reviewCopy({ ...ctx, raw: f.raw }, { encode: () => {} }), /different cut list.*yt cut preview --focus --for-review/)
})
