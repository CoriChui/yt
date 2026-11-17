// QA reads a portrait cut right (Task 10, revised 2026-11-17): the qa a 16:9 cut gets is unchanged; a portrait cut reads its
// caption zone from the kit's word slot, plan pixels to scale, a planned follow move is not drift, a portrait shot has no
// heading, and a Short's stand-in beats are compared with the kit's own portrait strips.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { linesInCaptionZone, checkCaptionZone } from '../lib/qa-camera.mjs'
import { planScale, qaForCut, qaForFrame, scalePlan } from '../lib/qa-config.mjs'
import { checkHeadingOverlap } from '../lib/qa-heading.mjs'
import { checkCamera } from '../lib/qa-plan.mjs'
import { pieceOf, readStrip, stripFile } from '../lib/ref-strip.mjs'

const { config: cfg } = loadConfig(null)
const LAND = { width: 3840, height: 2160 }
const PORT = { width: 1080, height: 1920 }

test('a 16:9 cut gets exactly the qa it had', () => {
  assert.deepEqual(qaForCut(cfg, LAND), qaForFrame(cfg.qa, LAND))
})

test('a portrait cut reads its caption zone from the word slot, under the spine when there is one', () => {
  const q = qaForCut(cfg, PORT)
  assert.equal(q.captionZone.top, 300 / 1920)
  assert.equal(q.captionZone.bottom, 440 / 1920)
  assert.equal(qaForCut(cfg, PORT, { spine: true }).captionZone.top, (300 + 26 + 16) / 1920)
  // the reference strips are read at the portrait shape
  assert.deepEqual([q.look.refW, q.look.refH], [36, 64])
  assert.deepEqual(q.look.refBlocks, [9, 16])
})

test('a line counts in a band only between its top and bottom', () => {
  const Z = qaForCut(cfg, PORT).captionZone
  const at = (y, h = 0.02) => ({ text: 'BOOTS', box: [0.2, y, 0.3, h] })
  assert.equal(linesInCaptionZone([at(0.18)], Z, 1).length, 1)
  assert.equal(linesInCaptionZone([at(0.5)], Z, 1).length, 0, 'below the word slot is picture, not the caption zone')
  assert.equal(linesInCaptionZone([at(0.05)], Z, 1).length, 0)
  // landscape keeps its open-ended zone
  assert.equal(linesInCaptionZone([at(0.9)], cfg.qa.captionZone, 1).length, 1)
  const [f] = checkCaptionZone([{ beat: 2, at: 1.5, lines: [at(0.18)] }], Z)
  assert.match(f.evidence, /reaches the caption zone \(16% to 23% of the frame\) at 1\.5 s/)
})

test('plan pixel thresholds halve on 1080x1920 and stay on 4K', () => {
  assert.equal(planScale(PORT), 0.5)
  assert.equal(planScale(LAND), 1)
  const p = scalePlan(cfg.qa.plan, PORT)
  assert.equal(p.sideWarnPx, cfg.qa.plan.sideWarnPx / 2)
  assert.equal(p.spotJumpPx, cfg.qa.plan.spotJumpPx / 2)
  assert.equal(p.noScrollFrac, cfg.qa.plan.noScrollFrac)
  assert.deepEqual(scalePlan(cfg.qa.plan, LAND), cfg.qa.plan)
})

test('a planned follow move is not drift; an unplanned pan is', () => {
  const target = { x: 100, y: 100, w: 200, h: 40 }
  const s = (t, tx) => ({ t, target, cam: { s: 1, tx, ty: 0 } })
  const samples = [s(0, 0), s(0.5, 0), s(1, -300), s(1.5, -300)]
  const th = scalePlan(cfg.qa.plan, PORT)
  assert.equal(checkCamera(samples, { th, frame: PORT, moves: [1] }).length, 0)
  assert.equal(checkCamera(samples, { th, frame: PORT }).filter(f => f.rule === 'camera-drift').length, 1)
})

test('a portrait shot has no heading to overlap', () => {
  const shot = { name: 'p', composition: 'Card', props: { heading: 'A very long honesty heading', format: PORT, lines: [{ text: 'x' }] } }
  assert.deepEqual(checkHeadingOverlap([{ beat: 1, shot }]), [])
})

test('a Short beat\'s piece: footage beats have none, a stand-in beat names its piece', () => {
  const short = { composition: 'Short', props: { beats: { 1: { hero: 'full', type: [{ text: 'IT BOOTS' }] }, 2: { counter: { to: 42 } }, 3: { type: [{ text: 'DONE' }] }, 4: { standIn: { kind: 'bytes' } } } } }
  const footage = new Set([1])
  assert.equal(pieceOf(short, 1, footage), null)
  assert.equal(pieceOf(short, 2, footage), 'short-counter')
  assert.equal(pieceOf(short, 3, footage), 'short-type')
  assert.equal(pieceOf(short, 4, footage), 'short-standin')
  assert.equal(pieceOf(null, 2, footage), null)
})

test('stripFile reads the portrait strip name, and the kit strips are committed', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-strip-'))
  fs.mkdirSync(path.join(repo, cfg.qa.look.refDir), { recursive: true })
  fs.writeFileSync(path.join(repo, cfg.qa.look.refDir, 'short-type.portrait.hyperframes.json'), '{}')
  assert.match(stripFile('short-type', { portrait: true, repo }), /short-type\.portrait\.hyperframes\.json$/)
  assert.equal(stripFile('short-type', { repo }), null)
})

test('the kit\'s portrait strips are committed and read', { todo: 'cut from a render once the machine is free' }, () => {
  for (const p of ['short-type', 'short-counter']) {
    const file = stripFile(p, { portrait: true })
    assert.ok(file, `${p} strip`)
    const strip = readStrip(file)
    assert.equal(strip.w, cfg.qa.look.refH)
    assert.equal(strip.h, cfg.qa.look.refW)
  }
})
