// Live previews play a component's own params on a real-looking subject (live.js). These check that every subject and
// kind previews.json promises is drawn, that live frames are never blank at rest or mid-move, that the move really moves,
// that params a subject cannot show fall back to the abstract kind, and that the catalog checks preview.live.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { libraryDir, previewProblems } from '../lib/library/catalog.mjs'
import { KINDS, kindOf } from '../library/ui/previews.js'
import { LIVE, SUBJECTS, liveKind } from '../library/ui/live.js'
import { env, fakeCtx } from './helpers/fake-canvas.mjs'

const dir = libraryDir({})
const previews = JSON.parse(readFileSync(join(dir, 'previews.json'), 'utf8'))
const comps = readdirSync(join(dir, 'components')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, 'components', f), 'utf8')))
const SAMPLE = ['dolly-in', 'container-transform', 'dialog-open', 'tracking-in', 'teal-orange', 'rack-focus', 'game-boy-4', 'highlight-box']

function frame(kind, params, t, still = false, e = env()) {
  const ctx = fakeCtx(160, 90)
  kind.draw(ctx, 160, 90, params, t, still, e)
  return ctx.grid
}
const colours = (g) => new Set(g.filter((x) => x != null)).size
const times = (kind, params) => Array.from({ length: 7 }, (_, i) => (kind.period(params) * i) / 7)

test('live.js draws exactly the subjects previews.json lists, and each listed kind has a live renderer', () => {
  assert.deepEqual(Object.keys(SUBJECTS).sort(), Object.keys(previews.live.subjects).sort())
  for (const [name, s] of Object.entries(previews.live.subjects)) {
    for (const k of s.kinds) {
      assert.ok(LIVE[k], `${name} lists kind ${k}, which live.js has no renderer for`)
      assert.ok(k in previews.kinds, `${name} lists kind ${k}, which is not a preview kind`)
    }
  }
})

test('every subject draws every kind it lists from real catalog params, with no blank frame and nothing thrown', () => {
  const bad = []
  for (const [subject, s] of Object.entries(previews.live.subjects)) {
    for (const k of s.kinds) {
      const shown = comps.filter((c) => c.preview.kind === k).map((c) => ({ c, preview: { ...c.preview, live: { subject } } })).filter(({ preview }) => liveKind(preview))
      if (!shown.length) bad.push(`${subject} x ${k}: no component in the catalog has params it can show`)
      for (const { c, preview } of shown) {
        const kind = liveKind(preview)
        try {
          const e = env()
          if (colours(frame(kind, preview.params, kind.poster(preview.params), true, e)) < 2) bad.push(`${subject} x ${c.id}: blank still`)
          // a dip or a flash is one flat colour at its middle on purpose; every other frame shows the subject
          const flat = k === 'transition' && ['dip', 'flash'].includes(preview.params.kind)
          for (const t of times(kind, preview.params)) if (!flat && colours(frame(kind, preview.params, t, false, e)) < 2) bad.push(`${subject} x ${c.id}: blank at ${t.toFixed(2)} s`)
        } catch (err) {
          bad.push(`${subject} x ${c.id}: threw ${err.message}`)
        }
      }
    }
  }
  assert.deepEqual(bad, [])
})

test('the eight sample components play live, and the move changes the picture over the loop', () => {
  for (const id of SAMPLE) {
    const c = comps.find((x) => x.id === id)
    assert.ok(c?.preview.live, `${id} has no preview.live`)
    const kind = kindOf(c.preview)
    assert.equal(kind.live, true, `${id} falls back to the abstract kind`)
    assert.ok(kind.period(c.preview.params) > 0.5 && kind.period(c.preview.params) < 12, `${id} loops in ${kind.period(c.preview.params)} s`)
    // the fake canvas cannot see blur, so a focus pull counts as moving by its period alone
    if (c.preview.kind === 'focus') continue
    const e = env()
    const seen = new Set(times(kind, c.preview.params).map((t) => JSON.stringify(frame(kind, c.preview.params, t, false, e))))
    assert.ok(seen.size >= 2, `${id} shows the same picture all loop`)
  }
})

test('params a subject cannot show fall back to the abstract kind', () => {
  const orbit = { kind: 'camera', params: { move: 'orbit', seconds: 3, ease: 'inout', amount: 20 }, live: { subject: 'app' } }
  assert.equal(liveKind(orbit), null)
  assert.equal(kindOf(orbit), KINDS.camera)
  const noPiece = { kind: 'enter', params: { kind: 'scale', ms: 250, from: 92, overshoot: 0 }, live: { subject: 'dusk' } }
  assert.equal(kindOf(noPiece), KINDS.enter)
  const unknown = { kind: 'grade', params: {}, live: { subject: 'nowhere' } }
  assert.equal(kindOf(unknown), KINDS.grade)
  const none = comps.find((c) => !c.preview.live)
  assert.equal(kindOf(none.preview), KINDS[none.preview.kind])
})

test('the catalog checks preview.live: known subject, a kind it shows, short text on type only, hex palette', () => {
  const base = comps.find((c) => c.id === 'tracking-in').preview
  const p = (live, kind = base.kind, params = base.params) => previewProblems({ kind, params, live }, previews)
  assert.deepEqual(p({ subject: 'dusk', text: 'IT WORKS' }), [])
  assert.match(p({ subject: 'nowhere' }).join(), /not in previews.json/)
  assert.match(p({ subject: 'terminal' }).join(), /cannot show kind type/)
  assert.match(p({ subject: 'dusk', text: 'one two three four' }).join(), /at most 3 words/)
  assert.match(p({ subject: 'dusk', palette: ['#000000', 'red'] }).join(), /hex colours/)
  const cam = comps.find((c) => c.id === 'dolly-in').preview
  assert.match(p({ subject: 'app', text: 'GO' }, 'camera', cam.params).join(), /only works with the type kind/)
})

test('every live block in the catalog passes the catalog check', () => {
  const bad = comps.filter((c) => c.preview.live).flatMap((c) => previewProblems(c.preview, previews).map((m) => `${c.id}: ${m}`))
  assert.deepEqual(bad, [])
})
