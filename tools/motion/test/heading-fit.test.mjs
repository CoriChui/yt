// A heading that does not fit one row at its size shrinks to fit, down to 75 percent of its size; below that it is refused.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { standInFitProblems } from '../hf/StandIn/scene.mjs'
import { headingHtml } from '../hf/_shared/kit.mjs'
import { HEADING, HEADING_FLOOR, headingFit } from '../lib/heading.mjs'
import { sceneProblems } from '../lib/props.mjs'
import { shotProps } from '../lib/shots.mjs'
import { standInHeading } from '../lib/standin.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { hfHeadingLayout } from '../../roughcut/lib/qa-heading.mjs'

const { config } = loadConfig(null)
const MARTIAN = 0.75
// the three real StandIn forWhat lines of the release video
const RELEASE = ['the release check in a terminal pane', 'the push command in a terminal pane', 'the game on its itch page, in the browser']
const NINETY = 'x'.repeat(90)

test('headingFit: one row at full size when it fits, shrunk to fit above that, refused below 75 percent', () => {
  assert.deepEqual(headingFit('W'.repeat(56), MARTIAN), { size: HEADING.size, fits: true, count: 56, most: 56, mostAtFloor: 75 })
  const f = headingFit('W'.repeat(65), MARTIAN)
  assert.equal(f.fits, true)
  assert.ok(f.size < HEADING.size && f.size >= HEADING.size * HEADING_FLOOR, `${f.size}`)
  assert.ok(65 * f.size * (MARTIAN + 0.08) <= 1600, 'the shrunk heading really fits 1600 px')
  assert.equal(headingFit('W'.repeat(75), MARTIAN).fits, true)
  assert.equal(headingFit('W'.repeat(76), MARTIAN).fits, false)
  assert.equal(headingFit(NINETY, MARTIAN).fits, false)
})

test('the three release StandIn headings (60, 59 and 65 characters) pass, and a 90 character one is still refused', () => {
  const look = { ...config.look.motion, ...config.look.motion.hf }
  const lens = RELEASE.map(w => [...standInHeading(w)].length)
  assert.deepEqual(lens, [60, 59, 65])
  for (const w of RELEASE) assert.deepEqual(standInFitProblems({ panes: 1, captions: ['a'], forWhat: w }, look), [], w)
  const bad = standInFitProblems({ panes: 1, captions: ['a'], forWhat: 'y'.repeat(70) }, look)
  assert.equal(bad.length, 1)
  assert.match(bad[0], /^heading is 94 characters and a heading fits one row at 75 at most/)
})

test('Card and Lines take a 65 character heading; a 90 character one is refused with the most that fits', () => {
  const run = (comp, heading) => {
    const shot = { name: 's', composition: comp, engine: 'hyperframes', props: { seconds: 4, lines: [{ text: 'x' }], heading } }
    return sceneProblems(comp, shotProps({ shots: [shot] }, shot, { config, cut: null }), { engine: 'hyperframes' })
  }
  for (const comp of ['Card', 'Lines']) {
    assert.deepEqual(run(comp, 'W'.repeat(65)), [], comp)
    const bad = run(comp, NINETY)
    assert.equal(bad.length, 1, comp)
    assert.match(bad[0], /heading is 90 characters and a heading fits one row at 75 at most/)
  }
})

test('the page draws a shrunk heading at the fitted size, and a heading that fits at HEADING.size', () => {
  const size = html => Number(html.match(/font-size:([\d.]+)px/)[1])
  assert.equal(size(headingHtml('A short title', { look: { font: 'Martian Mono' } })), HEADING.size)
  const s = size(headingHtml('W'.repeat(65), { look: { font: 'Martian Mono' } }))
  assert.ok(s < HEADING.size && s >= HEADING.size * HEADING_FLOOR, `${s}`)
})

test('heading-overlap measures the shrunk heading: 65 characters is one row inside the band, 90 wraps and still counts as two rows', () => {
  const look = { font: 'Martian Mono' }
  const fit = hfHeadingLayout('Lines', { heading: 'W'.repeat(65), lines: [{ text: 'x' }] }, look)
  assert.equal(fit.heading.rows, 1)
  assert.ok(fit.heading.y1 <= Math.ceil(HEADING.top + HEADING.size * HEADING.line), 'a shrunk heading is not taller than one row at full size')
  assert.equal(hfHeadingLayout('Lines', { heading: NINETY, lines: [{ text: 'x' }] }, look).heading.rows, 2)
})

// --keys: a refused shot has no key and says why; the others keep theirs
const here = path.dirname(fileURLToPath(import.meta.url))
const RENDER = path.join(here, '..', 'render.mjs')
const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })
test('--keys: a refused shot gets no key and its reason, and the other shots in the list keep their keys', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-keys-')))
  made.push(dir)
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'video-out') } }))
  const list = path.join(dir, 'motion.json')
  fs.writeFileSync(list, JSON.stringify({ out: path.join(dir, 'out'), shots: [
    { name: 'good', composition: 'Card', props: { seconds: 2, lines: [{ text: 'Hi' }] } },
    { name: 'bad', composition: 'Card', props: { seconds: 2, heading: NINETY, lines: [{ text: 'Hi' }] } },
    { name: 'good2', composition: 'Card', props: { seconds: 2, lines: [{ text: 'Ho' }] } },
  ] }))
  const r = spawnSync(process.execPath, [RENDER, list, '--keys'], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const k = JSON.parse(r.stdout.trim().split('\n').pop())
  assert.match(k.good.final, /^[0-9a-f]{40}$/)
  assert.match(k.good2.final, /^[0-9a-f]{40}$/)
  assert.equal(k.bad.final, undefined)
  assert.match(k.bad.refused, /^bad: Card: heading is 90 characters/)
  // a real render still stops on the refusal
  const render = spawnSync(process.execPath, [RENDER, list, '--only', 'bad'], { encoding: 'utf8' })
  assert.notEqual(render.status, 0)
  assert.match(render.stderr, /bad: Card: heading is 90 characters/)
})
