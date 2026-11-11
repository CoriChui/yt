// Glitches from looking at the real page: dark-page contrast, side panel beside the list, ruler labels that
// overlap, and a beat block with no number. Each one is a rule here.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { analyzeCut } from '../../roughcut/lib/story-inputs.mjs'
import { buildTimeline } from '../lib/timeline.mjs'
import { timelineHtml } from '../lib/timeline-html.mjs'
import { loadFixtureCut, syntheticCut } from './helpers.mjs'

const loaded = loadConfig(null).config
const config = { ...loaded, paths: { ...loaded.paths, output: mkdtempSync(join(tmpdir(), 'tll-')) } }
const base = { config, file: '/nowhere/cut.json', root: null }
const page = (raw) => timelineHtml(buildTimeline(raw, { ...base, story: analyzeCut(raw, base) }), { config })

// the storyboard page's own palette (tools/storyboard/lib/sheet.mjs :root)
const PAGE_BG = '#111118'

const lum = (hex) => {
  const h = hex.length === 4 ? '#' + [...hex.slice(1)].map((c) => c + c).join('') : hex
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const HEX = /#[0-9a-fA-F]{3,6}\b/

function rules(css) {
  return [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }))
}
const decl = (body, prop) => body.match(new RegExp(`(?:^|;)\\s*${prop}:\\s*(${HEX.source})`))?.[1]

test('every text colour in the timeline css reads on the dark page, at 4.5 to 1 or better', () => {
  const css = page(loadFixtureCut()).css
  const rs = rules(css)
  const backgrounds = new Set([PAGE_BG])
  // backgrounds that carry text: rows, the scene row, the panel; not swatches, video or legend chips
  for (const r of rs) {
    const bg = decl(r.body, 'background')
    if (bg && !/tl-sw|tl-key|video|warnkey/.test(r.sel)) backgrounds.add(bg)
  }
  const texts = []
  for (const r of rs) {
    if (/rect|path|line|tl-tick$|tl-find|tl-dec$|tl-ph|tl-peak|tl-scene$|tl-beat|tl-key i|tl-num|tl-mark/.test(r.sel) && !/label|name|empty/.test(r.sel)) continue
    for (const p of ['color', 'fill']) {
      const c = decl(r.body, p)
      if (c) texts.push({ sel: r.sel, c })
    }
  }
  assert.ok(texts.length >= 8, 'found the text colours')
  for (const t of texts) for (const bg of backgrounds) assert.ok(ratio(t.c, bg) >= 4.5, `${t.sel} ${t.c} on ${bg} is ${ratio(t.c, bg).toFixed(2)}`)
  const root = rs.find((r) => r.sel === '.tl')
  assert.ok(decl(root.body, 'color'), 'the section sets its own text colour')
  // the section paints no background of its own, so the page's dark one shows through
  assert.equal(decl(root.body, 'background'), undefined)
})

test('numbers on beat blocks and scene names read on their own fills', () => {
  for (const raw of [loadFixtureCut(), syntheticCut(36, 274)]) {
    const p = page(raw)
    // every number text carries a fill chosen for its block (the dead loop that stood here is covered by this)
    const pairs = [...p.body.matchAll(/<rect class="tl-beat"[^>]*?fill="(#[0-9a-f]{6})"[^>]*>(?:<title>[^<]*<\/title>)?<\/rect><text class="tl-num"[^>]*?fill="(#[0-9a-f]{6})"/g)]
    assert.ok(pairs.length > 3, 'number texts found')
    assert.equal(pairs.length, (p.body.match(/class="tl-num"/g) ?? []).length, 'every number is paired with its block')
    for (const [, bg, fg] of pairs) assert.ok(ratio(fg, bg) >= 4.5, `${fg} on ${bg}`)
    const nameFill = decl(p.css.match(/\.tl \.tl-scene-name\{[^}]*\}/)[0].replace(/^[^{]*\{/, ''), 'fill')
    for (const m of p.body.matchAll(/<rect class="tl-scene"[^>]*fill="(#[0-9a-f]{6})"/g)) assert.ok(ratio(nameFill, m[1]) >= 4.5, `scene ${m[1]}`)
  }
})

test('the side panel sits beside the index list and stays in view', () => {
  const p = page(loadFixtureCut())
  const split = p.body.match(/<div class="tl-split">([\s\S]*?)<\/div>\s*<script type="application\/json"/)
  assert.ok(split, 'a split wrapper holds both')
  assert.ok(split[1].indexOf('tl-index') >= 0 && split[1].indexOf('tl-panel') > split[1].indexOf('tl-index'))
  assert.match(p.css, /\.tl \.tl-split\{[^}]*display:flex/)
  assert.match(p.css, /\.tl \.tl-panel\{[^}]*position:sticky/)
})

// estimated box of a ruler label: 6 px a character at the 10 px font
const boxes = (body) => [...body.matchAll(/<text class="tl-tick-label" x="([\d.]+)" y="\d+"( text-anchor="end")?>([^<]*)<\/text>/g)].map((m) => {
  const w = m[3].length * 6
  const x = Number(m[1])
  return m[2] ? [x - w, x] : [x, x + w]
})
const laneWidth = (body) => Number(body.match(/data-lane="ruler"[^>]*width="([\d.]+)"/)[1])

test('no two ruler labels overlap and none runs past the lane, on a long cut', () => {
  for (const raw of [syntheticCut(36, 274), syntheticCut(36, 1000), loadFixtureCut()]) {
    const p = page(raw)
    const bs = boxes(p.body).sort((a, b) => a[0] - b[0])
    assert.ok(bs.length >= 2)
    for (let i = 1; i < bs.length; i++) assert.ok(bs[i][0] >= bs[i - 1][1], `labels overlap: ${JSON.stringify(bs.slice(i - 1, i + 1))}`)
    assert.ok(bs.at(-1)[1] <= laneWidth(p.body) + 1)
    assert.ok(bs[0][0] >= 0)
  }
})

// the real tail: beats of 5, 6, 4 and 12 s at the end of a 274 s cut
const tail = () => {
  const cut = syntheticCut(36, 274)
  const lens = Array.from({ length: 32 }, () => (274 - 27) / 32).concat([5, 6, 4, 12])
  cut.beats.forEach((b, i) => { b.placeholder = lens[i] })
  return cut
}

test('every beat has its own block, at least minBlockPx wide, none on top of another', () => {
  const min = config.storyboard.timeline.minBlockPx
  for (const raw of [loadFixtureCut(), syntheticCut(36, 274), tail()]) {
    const p = page(raw)
    const rects = [...p.body.matchAll(/<rect class="tl-beat" data-n="(\d+)"[^>]*? x="([\d.]+)" y="2" width="([\d.]+)"/g)].map((m) => ({ n: +m[1], x: +m[2], w: +m[3] }))
    assert.equal(rects.length, raw.beats.length)
    rects.forEach((r, i) => {
      assert.ok(r.w >= min, `beat ${r.n} is ${r.w} wide`)
      if (i) assert.ok(r.x >= rects[i - 1].x + rects[i - 1].w - 0.02, `beat ${r.n} overlaps the one before`)
    })
  }
})

test('a block wide enough for its number carries it, so beat 35 of the real cut is not a blank sliver', () => {
  const p = page(tail())
  const nums = new Set([...p.body.matchAll(/<text class="tl-num"[^>]*>(\d+)<\/text>/g)].map((m) => m[1]))
  for (const n of ['32', '33', '34', '35', '36']) assert.ok(nums.has(n), `beat ${n} has its number`)
})

// round 2 of the look: scene labels stay readable while the lane scrolls to a selection, and the list follows it
import { labelX, scrollToRow, navSource } from '../lib/timeline-nav.mjs'

test('a scene label stays at the left edge of the view while its scene is on screen, and never leaves the scene', () => {
  assert.equal(labelX(100, 400, 40, 0), 104, 'scene fully in view: at its own start')
  assert.equal(labelX(100, 400, 40, 250), 254, 'scrolled into the scene: follows the left edge')
  assert.equal(labelX(100, 400, 40, 380), 356, 'near the end: stops so the text stays inside the scene')
  assert.equal(labelX(100, 130, 40, 120), 104, 'a scene shorter than its label keeps the start')
})

test('the list scrolls the nearest way to show the selected row, and not at all when it is in view', () => {
  assert.equal(scrollToRow(0, 300, 100, 20), 0, 'in view')
  assert.equal(scrollToRow(0, 300, 400, 20), 120, 'below: its bottom lands at the bottom edge')
  assert.equal(scrollToRow(500, 300, 450, 20), 450, 'above: its top lands at the top edge')
  assert.equal(scrollToRow(0, 300, 290, 20), 10, 'half hidden at the bottom')
})

test('the page script uses both, from the same text the tests run', () => {
  const p = page(loadFixtureCut())
  assert.ok(navSource().includes('function labelX'))
  assert.ok(navSource().includes('function scrollToRow'))
  assert.match(p.script, /labelX\(/)
  assert.match(p.script, /scrollToRow\(/)
  assert.match(p.script, /\.tl-list/)
})

test('scene labels carry their scene span, and the index sits in its own scroll box', () => {
  const p = page(loadFixtureCut())
  const names = [...p.body.matchAll(/<text class="tl-scene-name"[^>]*>/g)].map((m) => m[0])
  assert.ok(names.length >= 2)
  for (const n of names) assert.match(n, /data-x0="[\d.]+" data-x1="[\d.]+" data-w="\d+"/)
  assert.match(p.body, /<div class="tl-list">\s*<table class="tl-index"/)
  assert.match(p.css, /\.tl \.tl-list\{[^}]*overflow-y:auto/)
  assert.match(p.css, /\.tl \.tl-list\{[^}]*max-height:/)
})

// round 3: in a real browser the row was inside the list box but the box itself ran off the bottom of the window
import { rowTopIn } from '../lib/timeline-nav.mjs'

test('a row position inside the list is measured from rects, not from offsetTop (a table is the offset parent)', () => {
  assert.equal(rowTopIn(978, 460, 302), 820, 'row rect top 978, list rect top 460, list scrolled 302')
  assert.equal(rowTopIn(500, 460, 0), 40)
})

test('the list box is short enough to sit in the window, and a selection that is still off-screen scrolls the page the nearest way', () => {
  const p = page(loadFixtureCut())
  const vh = Number(p.css.match(/\.tl \.tl-list\{[^}]*max-height:(\d+)vh/)?.[1])
  assert.ok(vh > 0 && vh <= 60, 'max-height in vh, at most 60')
  assert.ok(navSource().includes('function rowTopIn'))
  assert.match(p.script, /rowTopIn\(/)
  assert.match(p.script, /scrollIntoView\(\{ block: 'nearest' \}\)/)
  assert.doesNotMatch(p.script, /offsetTop/)
})

// round 4: the page jumped on load and scrolled during playback, because every select ran scrollIntoView
import { movesPage } from '../lib/timeline-nav.mjs'

test('only a user selection (click or key) moves the page; load and playback move the list box only', () => {
  assert.equal(movesPage('user'), true)
  assert.equal(movesPage('load'), false)
  assert.equal(movesPage('play'), false)
  assert.equal(movesPage(undefined), false, 'an unnamed source never moves the page')
})

test('the page script gates scrollIntoView on movesPage and every select names its source', () => {
  const p = page(loadFixtureCut())
  assert.ok(navSource().includes('function movesPage'))
  assert.match(p.script, /if \(movesPage\(source\)\) row\.scrollIntoView\(\{ block: 'nearest' \}\)/)
  assert.match(p.script, /select\(0, 0, 'load'\)/)
  assert.match(p.script, /select\(i, null, 'play'\)/)
  assert.match(p.script, /function select\(i, seekTo, source\)/)
  const calls = [...p.script.matchAll(/[^.\w]select\((.*?)\);/g)].map((m) => m[1])
  assert.equal(calls.length, 7, 'every select call is found')
  for (const a of calls) assert.match(a, /, '(user|load|play)'$/, `select(${a}) names its source`)
  assert.equal(calls.filter((a) => a.endsWith("'user'")).length, 5, 'two lane clicks, a row click, the arrow keys, Enter')
})
