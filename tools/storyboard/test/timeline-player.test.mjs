import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { timelinePage } from '../lib/timeline-page.mjs'
import { loadFixtureCut } from './helpers.mjs'

const loaded = loadConfig(null).config
const out = mkdtempSync(join(tmpdir(), 'tlp-'))
const config = { ...loaded, paths: { ...loaded.paths, output: out } }
const raw = loadFixtureCut()
const ctx = (draft) => ({ config, file: join(out, 'cut.json'), root: null, htmlDir: join(out, 'storyboard'), draft })
const sidecar = (n, video) => ({ video, voiceLines: [{ n: 1, sec: 1.5 }], beats: Array.from({ length: n }, (_, i) => ({ n: i + 1, previewStart: i * 5, previewLen: 5 })) })
const spy = () => {
  const seen = {}
  return {
    seen,
    hooks: {
      build: (r, i) => { seen.build = i.draft; return { beats: Array.from({ length: raw.beats.length }, (_, k) => ({ start: k * 5, end: k * 5 + 5 })), totalSec: raw.beats.length * 5 } },
      html: (t, o) => { seen.html = o.draft; return { css: '', body: '', script: '' } },
      warn: (m) => { (seen.warns ||= []).push(m) },
    },
  }
}

test('a current draft reaches the page with an encoded link and the beats merged with their start and end', () => {
  const weird = join(out, 'storyboard', 'my video #1 ?x 100% 日本-draft.mp4')
  const s = spy()
  timelinePage(raw, ctx(sidecar(raw.beats.length, weird)), { ...s.hooks, state: () => ({ ok: true }) })
  assert.equal(s.seen.html.ok, true)
  assert.equal(s.seen.html.videoHref, 'my%20video%20%231%20%3Fx%20100%25%20%E6%97%A5%E6%9C%AC-draft.mp4')
  assert.equal(s.seen.html.beats.length, raw.beats.length)
  assert.deepEqual(s.seen.html.beats[1], { start: 5, end: 10, previewStart: 5, previewLen: 5 })
  assert.deepEqual(s.seen.build, { ok: true, voiceLines: [{ n: 1, sec: 1.5 }] })
})

test('a stale draft gives the page its reason and the timeline no measured voice', () => {
  const s = spy()
  const why = 'the draft is out of date, run yt storyboard --draft'
  timelinePage(raw, ctx(sidecar(raw.beats.length, join(out, 'x.mp4'))), { ...s.hooks, state: () => ({ ok: false, why }) })
  assert.deepEqual(s.seen.html, { ok: false, why })
  assert.equal(s.seen.build.ok, false)
})

test('no sidecar at all passes no draft', () => {
  const s = spy()
  timelinePage(raw, ctx(null), s.hooks)
  assert.equal(s.seen.html, null)
  assert.equal(s.seen.build, null)
})

test('a state check that throws is one reason on the page, not a crash', () => {
  const s = spy()
  const r = timelinePage(raw, ctx(sidecar(3, join(out, 'x.mp4'))), { ...s.hooks, state: () => { throw new Error('boom') } })
  assert.ok(r)
  assert.equal(s.seen.html.ok, false)
  assert.match(s.seen.html.why, /could not be checked/)
})

test('a sidecar whose video is gone gives "the draft video is gone", with the real checks', () => {
  mkdirSync(join(out, 'storyboard'), { recursive: true })
  const r = timelinePage(raw, ctx(sidecar(raw.beats.length, join(out, 'storyboard', 'missing-draft.mp4'))))
  assert.ok(r)
  assert.match(r.body, /the draft video is gone/)
  assert.doesNotMatch(r.body, /<video/)
})

test('the voice lane says "draft voice, measured" only when the draft is current', () => {
  const ok = timelinePage(raw, ctx(sidecar(raw.beats.length, join(out, 'v.mp4'))), { state: () => ({ ok: true }) })
  assert.match(ok.body, /draft voice, measured/)
  const stale = timelinePage(raw, ctx(sidecar(raw.beats.length, join(out, 'v.mp4'))), { state: () => ({ ok: false, why: 'the draft is out of date, run yt storyboard --draft' }) })
  assert.doesNotMatch(stale.body, /draft voice, measured/)
  assert.match(stale.body, /out of date/)
})

test('a draft made without say shows the estimate with the reason, and its notes in one line', () => {
  const s = spy()
  const side = { ...sidecar(raw.beats.length, join(out, 'v.mp4')), voiceLines: [], notes: ['no draft voice: say not found', 'beat 3: its picture x.mp4 is gone, so the draft shows the slate instead'] }
  timelinePage(raw, ctx(side), { ...s.hooks, state: () => ({ ok: true }) })
  assert.deepEqual(s.seen.build, { ok: true, voiceLines: [], why: 'no draft voice: say not found' })
  assert.deepEqual(s.seen.html.notes, side.notes)
  const r = timelinePage(raw, ctx(side), { state: () => ({ ok: true }) })
  assert.doesNotMatch(r.body, /draft voice, measured/)
  assert.match(r.body, /estimated, 165 words a minute; no draft voice: say not found/)
  const line = r.body.match(/<p class="tl-draftline">([^\n]*?)<\/p>/)
  assert.ok(line, 'the draft line is there')
  assert.match(line[1], /Notes: no draft voice: say not found; beat 3: its picture x\.mp4 is gone, so the draft shows the slate instead\./)
})

test('a draft file that cannot be read is its own line on the page, not "No draft video yet"', () => {
  const r = timelinePage(raw, ctx({ broken: true, why: 'the draft file cut-draft.json cannot be read, run yt storyboard --draft' }))
  assert.ok(r)
  assert.match(r.body, /No usable draft video: the draft file cut-draft\.json cannot be read, run yt storyboard --draft\./)
  assert.doesNotMatch(r.body, /No draft video yet/)
  assert.doesNotMatch(r.body, /<video/)
})
