import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { libraryDir, loadCatalog, promptOf, recipeFromRequest, saveRecipe } from '../lib/library/catalog.mjs'
import { libraryMain } from '../lib/library/cli.mjs'
import { openList } from '../render.mjs'

const motionMjs = join(dirname(fileURLToPath(import.meta.url)), '..', 'motion.mjs')

function world() {
  const lib = mkdtempSync(join(tmpdir(), 'motion-cli-lib-'))
  cpSync(libraryDir({}), lib, { recursive: true })
  const { components } = loadCatalog(lib)
  saveRecipe(lib, recipeFromRequest({ name: 'Pixel intro', target: 'video', lengthSec: 4, components: ['pixel-art', 'dolly-in', 'chiptune-sting'] }, components))
  const video = mkdtempSync(join(tmpdir(), 'motion-cli-video-'))
  writeFileSync(join(video, 'video.json'), JSON.stringify({ slug: 'cli-test', title: 'Test', pitch: { id: 'cli-test-1' }, paths: { output: join(video, 'out') } }))
  const outs = []
  const errs = []
  const run = (sub, args, extra = {}) => libraryMain(sub, args, { dir: lib, cwd: video, env: {}, out: (s) => outs.push(s), err: (s) => errs.push(s), ...extra })
  return { lib, video, components, outs, errs, run }
}

test('recipes lists the saved recipes', async () => {
  const w = world()
  assert.equal(await w.run('recipes', []), 0)
  assert.match(w.outs.join('\n'), /^pixel-intro  video, 4 s, 3 components  Pixel intro/)
})

test('prompt prints the composed text, the same as the composer gives, and takes overrides', async () => {
  const w = world()
  assert.equal(await w.run('prompt', ['pixel-intro']), 0)
  const recipe = JSON.parse(readFileSync(join(w.lib, 'recipes', 'pixel-intro.json'), 'utf8'))
  assert.equal(w.outs[0], promptOf(recipe, w.components).text)
  assert.equal(w.outs[0], recipe.prompt)
  w.outs.length = 0
  assert.equal(await w.run('prompt', ['pixel-intro', '--target', 'still', '--length', '9']), 0)
  assert.match(w.outs[0], /Target: still picture/)
  w.outs.length = 0
  assert.equal(await w.run('prompt', ['pixel-intro', '--length', '9']), 0)
  assert.match(w.outs[0], /video model shot, 9 s/)
})

test('prompt refuses a missing recipe, a bad target, a bad length and an unknown option', async () => {
  const w = world()
  assert.equal(await w.run('prompt', ['ghost']), 1)
  assert.match(w.errs.at(-1), /no recipe "ghost"\. Saved recipes: pixel-intro/)
  assert.equal(await w.run('prompt', ['pixel-intro', '--target', 'film']), 1)
  assert.match(w.errs.at(-1), /--target must be/)
  assert.equal(await w.run('prompt', ['pixel-intro', '--length', '0']), 1)
  assert.equal(await w.run('prompt', ['pixel-intro', '--wat', 'x']), 1)
  assert.equal(await w.run('prompt', []), 1)
})

test('use writes the recipe into a new motion.json that the render tool opens', async () => {
  const w = world()
  assert.equal(await w.run('use', ['pixel-intro']), 0)
  const list = JSON.parse(readFileSync(join(w.video, 'motion.json'), 'utf8'))
  assert.equal(list.recipe.id, 'pixel-intro')
  assert.equal(list.recipe.target, 'video')
  assert.equal(list.recipe.lengthSec, 4)
  assert.match(list.recipe.prompt, /^Look: Pixel art look/)
  assert.deepEqual(list.shots, [])
  assert.match(w.outs[0], /Wrote recipe "pixel-intro"/)
  assert.match(w.outs[0], /Look: Pixel art look/)
  // the render tool reads a list with a recipe key without trouble
  writeFileSync(join(w.video, 'cut.json'), readFileSync(join(libraryDir({}), '..', '..', 'templates', 'project', 'cut.json'), 'utf8'))
  const opened = openList(join(w.video, 'motion.json'))
  assert.deepEqual(opened.list.shots, [])
})

test('use keeps the rest of an existing motion.json', async () => {
  const w = world()
  writeFileSync(join(w.video, 'motion.json'), JSON.stringify({ out: '', cut: 'cut.json', defaults: { Card: { a: 1 } }, shots: [{ name: 'title', composition: 'Card', beat: 1 }] }))
  assert.equal(await w.run('use', ['pixel-intro']), 0)
  const list = JSON.parse(readFileSync(join(w.video, 'motion.json'), 'utf8'))
  assert.deepEqual(list.shots, [{ name: 'title', composition: 'Card', beat: 1 }])
  assert.deepEqual(list.defaults, { Card: { a: 1 } })
  assert.equal(list.recipe.id, 'pixel-intro')
  // a second use replaces the recipe
  assert.equal(await w.run('use', ['pixel-intro']), 0)
})

test('use refuses outside a video folder and on a broken motion.json, and writes nothing', async () => {
  const w = world()
  const bare = mkdtempSync(join(tmpdir(), 'motion-cli-bare-'))
  assert.equal(await w.run('use', ['pixel-intro'], { cwd: bare }), 1)
  assert.match(w.errs.at(-1), /run it in a video folder/)
  assert.equal(existsSync(join(bare, 'motion.json')), false)
  writeFileSync(join(w.video, 'motion.json'), '{ nope')
  assert.equal(await w.run('use', ['pixel-intro']), 1)
  assert.match(w.errs.at(-1), /not valid JSON/)
  assert.equal(readFileSync(join(w.video, 'motion.json'), 'utf8'), '{ nope')
  writeFileSync(join(w.video, 'motion.json'), '[]')
  assert.equal(await w.run('use', ['pixel-intro']), 1)
  assert.equal(await w.run('use', ['ghost']), 1)
  assert.equal(await w.run('use', []), 1)
})

test('a library with problems is refused before anything runs', async () => {
  const w = world()
  writeFileSync(join(w.lib, 'components', 'zz.json'), '{ "id": "zz" }')
  assert.equal(await w.run('prompt', ['pixel-intro']), 1)
  assert.match(w.errs.at(-1), /the library has problems/)
})

test('library prints the link and the count, then waits', async () => {
  const w = world()
  let started
  const code = await w.run('library', ['--port', '0'], {
    startServer: async (o) => ((started = o), { url: 'http://127.0.0.1:1/tok/', idleMinutes: 30, closed: Promise.resolve(), close: async () => {} }),
    waitFor: async () => {},
  })
  assert.equal(code, 0)
  assert.equal(started.port, 0)
  assert.match(w.outs[0], /http:\/\/127\.0\.0\.1:1\/tok\//)
  assert.match(w.outs[1], /\d+ components/)
  assert.equal(await w.run('library', ['--port', 'abc']), 1)
})

test('the motion command routes the library commands and still refuses an unknown one', () => {
  const lib = mkdtempSync(join(tmpdir(), 'motion-cli-spawn-'))
  cpSync(libraryDir({}), lib, { recursive: true })
  const env = { ...process.env, YT_MOTION_LIBRARY: lib }
  const r = spawnSync(process.execPath, [motionMjs, 'recipes'], { encoding: 'utf8', env, cwd: lib })
  assert.equal(r.status, 0)
  assert.match(r.stdout, /No saved recipes/)
  const bad = spawnSync(process.execPath, [motionMjs, 'wat'], { encoding: 'utf8', env, cwd: lib })
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /yt motion library/)
  assert.match(bad.stderr, /yt motion render\|check/)
})
