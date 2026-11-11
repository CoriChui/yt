import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { analyzeCut } from '../../roughcut/lib/story-inputs.mjs'
import { buildTimeline } from '../lib/timeline.mjs'
import { laneLayout, timeToX } from '../lib/timeline-nav.mjs'
import { timelineHtml } from '../lib/timeline-html.mjs'
import { loadFixtureCut, syntheticCut } from './helpers.mjs'

const loaded = loadConfig(null).config
const config = { ...loaded, paths: { ...loaded.paths, output: mkdtempSync(join(tmpdir(), 'tlh-')) } }
const base = { config, file: '/nowhere/cut.json', root: null }
const NASTY = '<b>x</b> "q" & </script><script>alert(1)</script>'
const all = (p) => p.css + p.body + p.script
const dataOf = (p) => {
  const m = p.body.match(/<script type="application\/json" id="tl-data">([\s\S]*?)<\/script>/)
  assert.ok(m, 'data block present')
  return m[1]
}
const build = (raw, extra = {}) => buildTimeline(raw, { ...base, story: analyzeCut(raw, base), ...extra })
const px = (cfg) => ({ pagePx: cfg.storyboard.timeline.lanePx, minBlockPx: cfg.storyboard.timeline.minBlockPx })

test('text from the cut list never appears unescaped, and the data block cannot close its script', () => {
  const raw = loadFixtureCut()
  raw.beats[0].label = NASTY
  raw.beats[0].scene = NASTY
  raw.beats[0].voice = NASTY
  raw.beats[0].evidence = NASTY
  raw.beats[0].note = NASTY
  raw.beats[2].decisions = [NASTY]
  raw.name = NASTY
  const t = build(raw)
  const p = timelineHtml(t, { config })
  const out = all(p)
  assert.doesNotMatch(out, /<b>/)
  assert.doesNotMatch(out, /alert\(1\)<\/script>/)
  const data = dataOf(p)
  assert.ok(!data.includes('<'), 'no raw < in the data block')
  assert.ok(!data.includes('</script>'))
  const back = JSON.parse(data)
  assert.equal(back.beats[0].label, NASTY)
  assert.equal(back.beats[0].voice, NASTY)
  // exactly the page's own script tags: the data block and the code
  assert.equal((out.match(/<script/g) || []).length, 2)
  assert.equal((out.match(/<\/script>/g) || []).length, 2)
  assert.ok(p.body.includes('&lt;b&gt;x&lt;/b&gt; &quot;q&quot; &amp; &lt;/script&gt;'))
})

test('the line separators are escaped in the data block', () => {
  const raw = loadFixtureCut()
  raw.beats[1].note = 'a\u2028b\u2029c'
  const p = timelineHtml(build(raw), { config })
  const data = dataOf(p)
  assert.ok(!data.includes('\u2028') && !data.includes('\u2029'))
  assert.equal(JSON.parse(data).beats[1].note, 'a\u2028b\u2029c')
})

test('one rect per beat with data-n, width proportional to seconds', () => {
  const t = build(loadFixtureCut())
  const p = timelineHtml(t, { config })
  const rects = [...p.body.matchAll(/<rect class="tl-beat"[^>]*>/g)].map((m) => m[0])
  assert.equal(rects.length, t.beatCount)
  const ws = rects.map((r, i) => {
    assert.match(r, new RegExp(`data-n="${i + 1}"`))
    assert.match(r, /tabindex="0"/)
    return Number(r.match(/ width="([\d.]+)"/)[1])
  })
  const lay = laneLayout(t.beats, px(config))
  const per = ws[0] / t.beats[0].len
  t.beats.forEach((b, i) => {
    assert.ok(Math.abs(ws[i] - lay.blocks[i].w) < 0.01)
    if (b.len * (lay.widthPx / t.totalSec) > 6.5) assert.ok(Math.abs(ws[i] / b.len - per) < 0.01, 'proportional')
  })
})

test('scene bands match the model, a diamond per peak, ruler ticks match, one index row per beat', () => {
  const t = build(loadFixtureCut())
  const p = timelineHtml(t, { config })
  assert.equal((p.body.match(/class="tl-scene"/g) || []).length, t.scenes.length)
  assert.equal((p.body.match(/class="tl-peak"/g) || []).length, t.beats.filter((b) => b.peak).length)
  assert.equal((p.body.match(/class="tl-tick"/g) || []).length, t.ticks.length)
  assert.equal((p.body.match(/<tr class="tl-row"/g) || []).length, t.beatCount)
  for (const s of t.scenes) assert.ok(p.body.includes(`>${s.scene}<`))
  assert.match(p.body, /<svg[^>]*role="group"/)
  assert.match(p.body, /<title>/)
})

test('every x goes through timeToX, even with a minimum width forcing the lane wider', () => {
  const raw = syntheticCut(80, 900)
  for (let i = 0; i < 40; i++) raw.beats[i].placeholder = 0.05
  const t = build(raw)
  const p = timelineHtml(t, { config })
  const lay = laneLayout(t.beats, px(config))
  assert.ok(lay.widthPx > 1100, 'the minimum forced the lane wider')
  const num = (s, a) => Number(s.match(new RegExp(` ${a}="(-?[\\d.]+)"`))[1])
  const ticks = [...p.body.matchAll(/<line class="tl-tick"[^>]*>/g)].map((m) => m[0])
  t.ticks.forEach((k, i) => assert.ok(Math.abs(num(ticks[i], 'x1') - timeToX(lay, t.beats, k.sec)) < 0.01, `tick ${k.sec}`))
  const segs = [...p.body.matchAll(/<rect class="tl-voice[^"]*"[^>]*>/g)].map((m) => m[0])
  assert.equal(segs.length, t.voice.segments.length)
  t.voice.segments.forEach((s, i) => assert.ok(Math.abs(num(segs[i], 'x') - timeToX(lay, t.beats, s.start)) < 0.01, `voice ${s.n}`))
})

test('a voice line that overruns its beat is drawn in the warning colour and clamped to the lane', () => {
  const t = build(loadFixtureCut())
  const lay = laneLayout(t.beats, px(config))
  const p = timelineHtml(t, { config })
  const over = t.voice.segments.filter((s) => s.over > 0)
  assert.ok(over.length >= 1)
  assert.equal((p.body.match(/class="tl-voice tl-over"/g) || []).length, over.length)
  const t2 = structuredClone(t)
  const last = t2.voice.segments.at(-1)
  last.end = t2.totalSec
  last.rawEnd = t2.totalSec + 30
  last.over = 30
  last.clamped = true
  const p2 = timelineHtml(t2, { config })
  const segs = [...p2.body.matchAll(/<rect class="tl-voice[^"]*"[^>]*>/g)].map((m) => m[0])
  const s = segs.at(-1)
  const x = Number(s.match(/ x="([\d.]+)"/)[1])
  const w = Number(s.match(/ width="([\d.]+)"/)[1])
  assert.ok(x + w <= lay.widthPx + 0.01)
  assert.match(s, /tl-over/)
})

test('the voice lane title is the model title; the meme colour has its own legend entry', () => {
  const t = build(loadFixtureCut())
  const p = timelineHtml(t, { config })
  assert.ok(p.body.includes(t.voice.title))
  assert.match(p.body, /class="tl-legend"/)
  for (const k of [...Object.keys(config.look.sketch.kinds), 'meme']) assert.ok(p.body.includes(`>${k}<`), k)
  assert.doesNotMatch(p.body, /tl-status-legend/)
})

test('status marks and their legend show only when a status is set', () => {
  const t = build(loadFixtureCut())
  t.beats[0].status = 'final'
  t.beats[1].status = 'stand-in'
  t.beats[2].status = 'card'
  t.counts = { final: 1, standin: 1, card: 1 }
  const p = timelineHtml(t, { config })
  assert.match(p.body, /tl-status-legend/)
  assert.equal((p.body.match(/class="tl-mark /g) || []).length, 3)
})

test('a cut with nothing optional draws every lane with a note and no NaN or undefined', () => {
  const raw = { name: 'Bare', fps: 30, media: {}, beats: [{ scene: 'S01', label: 'One', placeholder: 5 }, { scene: 'S01', label: 'Two', placeholder: 5 }] }
  const t = build(raw)
  const p = timelineHtml(t, { config })
  assert.doesNotMatch(all(p), /NaN|undefined|\[object/)
  for (const lane of ['ruler', 'scenes', 'beats', 'voice', 'share', 'decisions']) assert.match(p.body, new RegExp(`data-lane="${lane}"`), lane)
  assert.match(p.body, /no voice lines/)
  assert.match(p.body, /no decisions/)
  assert.equal((p.body.match(/<tr class="tl-row"/g) || []).length, 2)
  assert.equal(JSON.parse(dataOf(p)).beats.length, 2)
})

test('a model with no beats at all does not throw', () => {
  const t = { title: 'x', name: 'x', hash8: 'abcd1234', totalSec: 0, totalLabel: '0:00.0', beatCount: 0, beats: [], scenes: [], voice: { source: 'estimated', title: 't', segments: [] }, share: [], ticks: [], numbers: { peaks: [] }, findings: [], counts: { final: 0, standin: 0, card: 0 } }
  const p = timelineHtml(t, { config })
  assert.doesNotMatch(all(p), /NaN|undefined/)
  assert.match(p.body, /no beats/)
})

test('80 beats: a scroll box, every beat in the index list, a thin block still has a rect', () => {
  const raw = syntheticCut(80, 900)
  raw.beats[6].placeholder = 0.01
  const t = build(raw)
  // a cut list cannot hold a zero-second beat, but the model drawn from a stale file could: make one by hand
  t.beats[5].end = t.beats[5].start
  t.beats[5].len = 0
  const p = timelineHtml(t, { config })
  assert.match(p.css + p.body, /overflow-x:\s*auto/)
  assert.equal((p.body.match(/<tr class="tl-row"/g) || []).length, 80)
  const rects = [...p.body.matchAll(/<rect class="tl-beat"[^>]*>/g)].map((m) => m[0])
  assert.equal(rects.length, 80)
  const min = config.storyboard.timeline.minBlockPx
  for (const i of [5, 6]) assert.ok(Number(rects[i].match(/ width="([\d.]+)"/)[1]) >= min)
})

test('the script wires click through beatAtX, keys and the data block with textContent', () => {
  const p = timelineHtml(build(loadFixtureCut()), { config })
  assert.match(p.script, /^<script>/)
  assert.match(p.script, /function beatAtX\b/)
  assert.match(p.script, /function timeToX\b/)
  assert.match(p.script, /getElementById\('tl-data'\)/)
  assert.match(p.script, /textContent/)
  assert.match(p.script, /ArrowLeft/)
  assert.doesNotMatch(p.script, /innerHTML/)
  new Function(p.script.replace(/^<script>/, '').replace(/<\/script>$/, ''))
})

test('with no draft the page says so and gives the command; with a draft it embeds the video', () => {
  const t = build(loadFixtureCut())
  const none = timelineHtml(t, { config })
  assert.doesNotMatch(none.body, /<video/)
  assert.match(none.body, /yt storyboard --draft/)
  const stale = timelineHtml(t, { config, draft: { ok: false, why: 'the cut changed' } })
  assert.match(stale.body, /the cut changed/)
  assert.doesNotMatch(stale.body, /<video/)
  const beats = t.beats.map((b, i) => ({ start: b.start, end: b.end, previewStart: i * 5, previewLen: 5 }))
  const ok = timelineHtml(t, { config, draft: { ok: true, videoHref: 'a%20b%231.mp4', beats } })
  assert.match(ok.body, /<video[^>]*src="a%20b%231\.mp4"/)
  assert.equal(JSON.parse(dataOf(ok)).draft.beats.length, 12)
})

test('Unicode, spaces, #, ?, % and quotes in labels come through unchanged and escaped', () => {
  const raw = loadFixtureCut()
  const label = 'مرحبا 終わった #1 100% a?b "q" \'s\''
  raw.beats[0].label = label
  raw.beats[1].label = 'Tom & Jerry'
  const p = timelineHtml(build(raw), { config })
  assert.ok(p.body.includes('مرحبا 終わった #1 100% a?b &quot;q&quot; &#39;s&#39;'))
  assert.ok(p.body.includes('Tom &amp; Jerry'))
  assert.equal(JSON.parse(dataOf(p)).beats[0].label, label)
})

test('the numbers line shows the model numbers, and each finding with a beat gets a ruler marker', () => {
  const t = build(loadFixtureCut())
  const p = timelineHtml(t, { config })
  assert.ok(p.body.includes(`${t.numbers.artifactPct}%`))
  assert.match(p.body, /story-missing/)
  assert.equal((p.body.match(/class="tl-find /g) || []).length, t.findings.filter((f) => f.beats.length).length)
})

test('the status outline is in the stylesheet, not overridden, and selection and focus keep it', () => {
  const t = build(loadFixtureCut())
  t.beats[0].status = 'final'
  t.beats[1].status = 'stand-in'
  t.beats[2].status = 'card'
  const p = timelineHtml(t, { config })
  const rects = [...p.body.matchAll(/<rect class="tl-beat"[^>]*>/g)].map((m) => m[0])
  assert.match(rects[0], /data-status="final"/)
  assert.match(rects[1], /data-status="stand-in"/)
  assert.match(rects[2], /data-status="card"/)
  assert.doesNotMatch(rects.join(''), / stroke(-width|-dasharray)?=/, 'no presentation attribute for the stylesheet to override')
  const rule = (sel) => p.css.match(new RegExp(sel.replace(/[[\]"]/g, '\\$&') + '\\{([^}]*)\\}'))?.[1] ?? ''
  assert.match(rule('.tl .tl-beat[data-status="final"]'), /stroke:#e6e6ef/)
  assert.match(rule('.tl .tl-beat[data-status="stand-in"]'), /stroke-dasharray:4 2/)
  assert.match(rule('.tl .tl-beat[data-status="card"]'), /stroke-dasharray:1 2/)
  // selection and focus use outline, never stroke, and differ from each other
  const sel = rule('.tl .tl-beat.tl-sel')
  const foc = rule('.tl .tl-beat:focus')
  assert.ok(sel && foc)
  assert.doesNotMatch(sel + foc, /stroke/)
  assert.notEqual(sel, foc)
})

test('lane svgs are groups and the focusable blocks have a role and a label', () => {
  const p = timelineHtml(build(loadFixtureCut()), { config })
  assert.doesNotMatch(p.body, /<svg[^>]*role="img"/)
  assert.equal((p.body.match(/<svg[^>]*role="group"[^>]*aria-label=/g) || []).length, 6)
  for (const m of p.body.matchAll(/<rect class="tl-beat"[^>]*>/g)) assert.match(m[0], /role="button" aria-label="beat \d+/)
})

test('the side panel gets the frame image with an escaped relative src, or the card text', () => {
  const raw = loadFixtureCut()
  const t = build(raw)
  const dir = '/out/storyboard'
  t.beats[0].frame = { beat: 1, kind: 'footage', image: '/out/frames/a b#1?%20 "q".jpg' }
  t.beats[1].frame = { beat: 2, kind: 'placeholder', image: null, card: 'the bell <rings> here' }
  const p = timelineHtml(t, { config, htmlDir: dir })
  const data = JSON.parse(dataOf(p))
  assert.equal(data.beats[0].frame.src, '../frames/a%20b%231%3F%2520%20%22q%22.jpg')
  assert.equal(data.beats[1].frame.src, null)
  assert.equal(data.beats[1].frame.card, 'the bell <rings> here')
  assert.match(p.body, /<img id="tl-f-img" alt="" hidden>/)
  assert.doesNotMatch(p.body, /a b#1/)
  assert.match(p.script, /tl-f-img/)
  assert.match(p.script, /setAttribute\('src'/)
  // no htmlDir: no src, the page still draws
  const q = timelineHtml(t, { config })
  assert.equal(JSON.parse(dataOf(q)).beats[0].frame.src, null)
})

test('a hidden panel image stays hidden: the stylesheet has a [hidden] rule and the script clears alt', () => {
  const p = timelineHtml(build(loadFixtureCut()), { config })
  assert.match(p.css, /\.tl \.tl-panel img\[hidden\]\{display:none\}/)
  const elseBranch = p.script.match(/else \{ img\.removeAttribute\('src'\);([^}]*)\}/)
  assert.ok(elseBranch, 'the no-image branch exists')
  assert.match(elseBranch[1], /img\.setAttribute\('alt', ''\)/)
})
