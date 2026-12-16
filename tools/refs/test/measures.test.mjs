import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { heatmapPeaks, measureText, staleFields, textMeasures, writeMeasures } from '../lib/measures.mjs'
import { runtimeName } from '../../core/lib/foundation.mjs'
import { loadRubric } from '../lib/records.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-refs-')))
const NOW = Date.parse('2026-12-16T20:00:00Z')
const snap = (o = {}) => ({
  title: `I Spent 100 Days Building Snake With ${runtimeName()}`, duration: 600, view_count: 1000000, like_count: 20000, comment_count: 500,
  followers: 5000, published_at: '2026-11-16T20:00:00Z', chapters: [], heatmap: null, heatmap_reason: 'too few views', language: 'en', ...o,
})
const hm = (peaks, n = 100, dur = 100) => Array.from({ length: n }, (_, i) => ({ start: (i * dur) / n, end: ((i + 1) * dur) / n, value: peaks[i] ?? 0.05 }))
const tr = (text, o = {}) => ({ source: 'parakeet', words: text.split(/\s+/).length, segments: [{ start: 0, end: 5, text }], language: 'en', ...o })

test('title measures', () => {
  const m = textMeasures(snap(), null, { now: NOW })
  assert.equal(m.title_number, true)
  assert.equal(m.title_time_frame, true)
  assert.equal(m.title_ai_named, true)
  assert.equal(m.title_first_person, true)
  assert.equal(m.title_chars, 43)
  const plain = textMeasures(snap({ title: 'ChatGPT Plays Wordle' }), null, { now: NOW })
  assert.deepEqual([plain.title_number, plain.title_time_frame, plain.title_first_person, plain.title_ai_named], [false, false, false, true])
})

test('title_ai_named is a whole word and uses the given names', () => {
  assert.equal(textMeasures(snap({ title: 'Said it again' }), null, { now: NOW }).title_ai_named, false)
  assert.equal(textMeasures(snap({ title: 'Zork plays' }), null, { now: NOW, aiNames: ['Zork'] }).title_ai_named, true)
})

test('reach measures', () => {
  const m = textMeasures(snap(), null, { multiple: 15.84, now: NOW })
  assert.equal(m.views, 1000000)
  assert.equal(m.multiple, 15.8)
  assert.equal(m.age_days, 30)
  assert.equal(m.likes_per_view, 0.02)
  assert.equal(m.comments_per_view, 0.0005)
  assert.equal(m.length_sec, 600)
  assert.equal(m.chapters, 0)
})

test('no transcript gives null pace with a why', () => {
  const dir = tmp()
  measureText(dir, snap(), { source: 'none', segments: [] }, { now: NOW })
  const f = JSON.parse(fs.readFileSync(path.join(dir, 'measures.json'))).fields
  assert.equal(f.pace_wpm.value, null)
  assert.equal(f.pace_wpm.why, 'transcript source none')
  assert.equal(textMeasures(snap(), null, { now: NOW }).pace_wpm, null)
})

test('pace and connectives per 1000 words', () => {
  const text = 'but so and and because ' + 'word '.repeat(95)
  const m = textMeasures(snap({ duration: 60 }), tr(text.trim()), { now: NOW })
  assert.equal(m.pace_wpm, 100)
  assert.equal(m.pace_connectives_contrast, 30)
  assert.equal(m.pace_connectives_and, 20)
})

test('a non-English transcript has no connectives but keeps wpm', () => {
  const dir = tmp()
  measureText(dir, snap({ duration: 60 }), tr('aber und so weiter', { language: 'de' }), { now: NOW })
  const f = JSON.parse(fs.readFileSync(path.join(dir, 'measures.json'))).fields
  assert.equal(f.pace_connectives_contrast.value, null)
  assert.equal(f.pace_connectives_contrast.why, 'connectives are English words')
  assert.equal(f.pace_connectives_and.why, 'connectives are English words')
  assert.equal(f.pace_wpm.value, 4)
})

test('heatmap peaks: 12% merges into 10%, the highest of two wins', () => {
  const peaks = heatmapPeaks(hm({ 10: 0.8, 12: 0.5, 60: 0.9, 30: 0.3 }), 100)
  assert.deepEqual(peaks.slice(0, 2), [0.6, 0.1])
  assert.equal(peaks.includes(0.12), false)
  assert.deepEqual(heatmapPeaks(hm({ 10: 0.5, 12: 0.8, 60: 0.9 }), 100).slice(0, 2), [0.6, 0.12])
})

test('heatmap peaks: only local maxima count, rounded to 0.01', () => {
  const rising = Array.from({ length: 10 }, (_, i) => ({ start: i * 10, end: i * 10 + 10, value: i / 10 }))
  assert.deepEqual(heatmapPeaks(rising, 100), [0.9])
  assert.deepEqual(heatmapPeaks(hm({ 33: 1 }, 100, 1268), 1268), [0.33])
})

test('heatmap_open_max and no heatmap', () => {
  const open = textMeasures(snap({ duration: 100, heatmap: hm({ 0: 1, 50: 0.5 }) }), null, { now: NOW })
  assert.equal(open.heatmap_open_max, true)
  assert.deepEqual(open.heatmap_peaks.slice(0, 2), [0, 0.5])
  assert.equal(textMeasures(snap({ duration: 100, heatmap: hm({ 0: 0.5, 50: 1 }) }), null, { now: NOW }).heatmap_open_max, false)
  const dir = tmp()
  measureText(dir, snap(), null, { now: NOW })
  const f = JSON.parse(fs.readFileSync(path.join(dir, 'measures.json'))).fields
  assert.deepEqual(f.heatmap_peaks, { value: null, v: 1, why: 'too few views' })
  assert.equal(f.heatmap_open_max.why, 'too few views')
})

test('writeMeasures merges, keeping fields it was not given', () => {
  const dir = tmp()
  const rubric = loadRubric()
  writeMeasures(dir, { thumb_words: 3 }, rubric, { now: NOW })
  writeMeasures(dir, { views: { value: 5 }, thumb_face: { value: null, why: 'no thumb' } }, rubric, { now: NOW })
  const j = JSON.parse(fs.readFileSync(path.join(dir, 'measures.json')))
  assert.equal(j.schema_version, 1)
  assert.equal(j.rubric_version, rubric.version)
  assert.equal(j.measured_at, '2026-12-16T20:00:00Z')
  assert.deepEqual(j.fields.thumb_words, { value: 3, v: 1 })
  assert.deepEqual(j.fields.views, { value: 5, v: 1 })
  assert.deepEqual(j.fields.thumb_face, { value: null, v: 1, why: 'no thumb' })
  assert.throws(() => writeMeasures(dir, { nope: 1 }, rubric), /no rubric field "nope"/)
})

test('measureText skips fields done at the rubric v unless refresh', () => {
  const dir = tmp()
  const full = { multiple: 2, now: NOW }
  const hmap = hm({ 10: 1 }, 100, 600)
  assert.ok(measureText(dir, snap({ heatmap: hmap }), tr('a b c'), full).length > 0)
  const file = path.join(dir, 'measures.json')
  const j = JSON.parse(fs.readFileSync(file))
  j.fields.views.value = 7
  fs.writeFileSync(file, JSON.stringify(j))
  assert.deepEqual(measureText(dir, snap({ heatmap: hmap }), tr('a b c'), full), [])
  assert.equal(JSON.parse(fs.readFileSync(file)).fields.views.value, 7)
  j.fields.views.v = 0
  fs.writeFileSync(file, JSON.stringify(j))
  assert.deepEqual(measureText(dir, snap({ heatmap: hmap }), tr('a b c'), full), ['views'])
  assert.equal(JSON.parse(fs.readFileSync(file)).fields.views.value, 1000000)
  assert.ok(measureText(dir, snap({ heatmap: hmap }), tr('a b c'), { ...full, refresh: true }).length > 10)
})

test('a stored null with a why is recomputed when the input arrives', () => {
  const dir = tmp()
  const file = path.join(dir, 'measures.json')
  measureText(dir, snap(), null, { now: NOW })
  assert.equal(JSON.parse(fs.readFileSync(file)).fields.pace_wpm.value, null)
  const again = measureText(dir, snap({ duration: 60 }), tr('one two three four'), { now: NOW })
  assert.ok(again.includes('pace_wpm') && again.includes('heatmap_peaks') && !again.includes('views'))
  const f = JSON.parse(fs.readFileSync(file)).fields
  assert.deepEqual(f.pace_wpm, { value: 4, v: 1 })
  assert.equal(f.views.value, 1000000)
})

test('staleFields throws on an id the rubric lacks', () => {
  assert.throws(() => staleFields(tmp(), ['nope']), /no rubric field "nope"/)
})

test('a control with no transcript still gets title fields', () => {
  const dir = tmp()
  measureText(dir, snap(), null, { now: NOW })
  const f = JSON.parse(fs.readFileSync(path.join(dir, 'measures.json'))).fields
  assert.equal(f.title_chars.value, 43)
  assert.equal(f.pace_wpm.why, 'transcript source none')
})
