import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkMotionLibrary } from '../lib/checks.mjs'
import { libraryDir, loadCatalog, loadRecipes } from '../../motion/lib/library/catalog.mjs'

test('checkMotionLibrary is ok with no problems and fails with the first few', () => {
  const good = checkMotionLibrary([], { components: 81, recipes: 2 })
  assert.equal(good.level, 'ok')
  assert.match(good.detail, /81 components, 2 recipes/)
  const bad = checkMotionLibrary(['a', 'b', 'c', 'd', 'e'], { components: 1, recipes: 0 })
  assert.equal(bad.level, 'fail')
  assert.match(bad.detail, /a; b; c \(\+2 more\)/)
  assert.match(bad.fix, /assets\/motion-library/)
})

test('the shipped library passes the doctor check', () => {
  const cat = loadCatalog(libraryDir({}))
  const rec = loadRecipes(libraryDir({}), new Set(cat.components.map((c) => c.id)))
  assert.equal(checkMotionLibrary([...cat.problems, ...rec.problems], { components: cat.components.length, recipes: rec.recipes.length }).level, 'ok')
})
