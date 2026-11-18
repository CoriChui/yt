// A still frame must show something. The page draws one still per component at rest; a kind that paints
// shapes in the same colour as what is under them (or throws) leaves a blank frame. This draws every
// component's still on a coarse fake canvas and fails when the picture has fewer than two colours.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { libraryDir } from '../lib/library/catalog.mjs'
import { kindOf } from '../library/ui/previews.js'
import { env, fakeCtx } from './helpers/fake-canvas.mjs'

function stillOf(comp) {
  const kind = kindOf(comp.preview)
  const W = 160, H = 90
  const ctx = fakeCtx(W, H)
  kind.draw(ctx, W, H, comp.preview.params, kind.poster(comp.preview.params), true, env())
  return ctx.grid
}

const dir = libraryDir({})
const comps = readdirSync(join(dir, 'components')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, 'components', f), 'utf8')))

test('the fake canvas tells a blank picture from a drawn one', () => {
  const blank = fakeCtx(160, 90)
  blank.fillStyle = '#111'
  blank.fillRect(0, 0, 160, 90)
  blank.fillRect(40, 20, 50, 40)
  assert.equal(new Set(blank.grid).size, 1)
  const drawn = fakeCtx(160, 90)
  drawn.fillStyle = '#111'
  drawn.fillRect(0, 0, 160, 90)
  drawn.fillStyle = '#eee'
  drawn.fillRect(40, 20, 50, 40)
  assert.equal(new Set(drawn.grid).size, 2)
})

test('every component draws a still with at least two colours and nothing throws', () => {
  const bad = []
  for (const c of comps) {
    try {
      const colours = new Set(stillOf(c).filter((x) => x != null))
      if (colours.size < 2) bad.push(`${c.id} (${c.preview.kind}): blank, ${colours.size} colour`)
    } catch (e) {
      bad.push(`${c.id} (${c.preview.kind}): threw ${e.message}`)
    }
  }
  assert.deepEqual(bad, [])
})

test('object carry shows its object and arc on a lit frame in the still', () => {
  const c = comps.find((x) => x.id === 'object-carry')
  assert.ok(stillOf(c).filter((x) => x != null).length > 0)
  assert.ok(new Set(stillOf(c)).size >= 2)
})
