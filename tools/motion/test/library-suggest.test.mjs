import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inScreen, libraryDir, loadCatalog, loadRecipes, promptOf } from '../lib/library/catalog.mjs'
import { copyLibrary } from './library-copy.mjs'
import { clashesOf } from '../lib/library/compose.mjs'
import { libraryMain } from '../lib/library/cli.mjs'
import { matchScore, suggestStack, words } from '../lib/library/suggest.mjs'

const { components } = loadCatalog(libraryDir({}))
const ids = (r) => r.picks.map((p) => p.id)
const byId = new Map(components.map((c) => [c.id, c]))

function world() {
  const lib = mkdtempSync(join(tmpdir(), 'motion-suggest-lib-'))
  copyLibrary(lib)
  const outs = []
  const errs = []
  const run = (args, extra = {}) => libraryMain('suggest', args, { dir: lib, cwd: tmpdir(), env: {}, out: (s) => outs.push(s), err: (s) => errs.push(s), ...extra })
  return { lib, outs, errs, run }
}

test('words drops filler, stems lightly and keeps a word once', () => {
  assert.deepEqual(words('The terminal zooms to the build, zoom!'), ['terminal', 'zoom', 'build'])
})

test('the same sentence gives the same stack', () => {
  const a = suggestStack({ components, shot: 'a slow reveal of the city at golden hour' })
  const b = suggestStack({ components, shot: 'a slow reveal of the city at golden hour' })
  assert.deepEqual(a, b)
  assert.ok(a.picks.length > 0)
})

test('it picks at most one per category and nothing that clashes', () => {
  for (const shot of ['the terminal zooms to the build result', 'zoom in on the cursor click', 'a slow reveal at golden hour with grain']) {
    for (const screen of [false, true]) {
      const r = suggestStack({ components, shot, screen })
      const cats = r.picks.map((p) => p.cat)
      assert.equal(new Set(cats).size, cats.length, shot)
      assert.deepEqual(clashesOf(r.picks.map((p) => byId.get(p.id))), [], shot)
    }
  }
})

test('a clash with an earlier pick is skipped for the next best', () => {
  // two camera moves share a category, so after a pick the second is never chosen; a listed clash across categories is skipped too
  const a = { id: 'a-zoom', cat: 'camera', name: 'Zoom', desc: 'zoom', tags: [], rule: 'ok', numbers: [] }
  const b = { id: 'b-zoom-lens', cat: 'lens', name: 'Zoom lens', desc: 'zoom', tags: [], rule: 'ok', clashes: { 'a-zoom': 'no' }, numbers: [] }
  const c = { id: 'c-zoom-type', cat: 'type', name: 'Zoom type', desc: 'zoom', tags: [], rule: 'ok', numbers: [] }
  const r = suggestStack({ components: [a, b, c], shot: 'zoom zoom' })
  assert.ok(!(ids(r).includes('a-zoom') && ids(r).includes('b-zoom-lens')))
  assert.ok(ids(r).includes('c-zoom-type'))
})

test('a goes pair is preferred over an equal word match', () => {
  const base = { rule: 'ok', numbers: [], tags: [], desc: '' }
  const cam = { ...base, id: 'cam-one', cat: 'camera', name: 'Zoom camera', goes: ['lens-two'] }
  const l1 = { ...base, id: 'lens-one', cat: 'lens', name: 'Zoom blur lens' }
  const l2 = { ...base, id: 'lens-two', cat: 'lens', name: 'Zoom lens' }
  const r = suggestStack({ components: [cam, l1, l2], shot: 'zoom' })
  assert.ok(ids(r).includes('cam-one'))
  assert.ok(ids(r).includes('lens-two'), ids(r).join())
  assert.ok(!ids(r).includes('lens-one'))
  assert.match(r.picks.find((p) => p.id === 'lens-two').why, /goes with cam-one/)
})

test('rule-warn components are never picked unless passed with --pick', () => {
  const warned = components.filter((c) => c.rule === 'warn')
  assert.ok(warned.length > 10)
  for (const shot of ['typing ticks in the terminal', 'crash zoom to the result', 'blur the private text', 'the terminal screen with a cursor']) {
    const r = suggestStack({ components, shot, screen: true })
    for (const p of r.picks) assert.notEqual(byId.get(p.id).rule, 'warn', `${shot}: ${p.id}`)
  }
  const forced = suggestStack({ components, shot: 'typing ticks in the terminal', pick: ['typing-tick'] })
  assert.deepEqual(forced.problems, [])
  const row = forced.picks.find((p) => p.id === 'typing-tick')
  assert.equal(row.source, 'pick')
  assert.match(row.why, /rule warning: .*typing tick/i)
})

test('--screen ranks components scoped screen or both above scene ones', () => {
  const base = { rule: 'ok', numbers: [], desc: '', cat: 'camera', name: 'Zoom' }
  const scene = { ...base, id: 'aaa-zoom', scope: 'scene', tags: [] }
  const both = { ...base, id: 'mmm-zoom', scope: 'both', tags: ['screen'] }
  const scr = { ...base, id: 'zzz-zoom', scope: 'screen', tags: ['screen'] }
  assert.deepEqual(ids(suggestStack({ components: [scene, scr], shot: 'zoom' })), ['aaa-zoom'])
  const r = suggestStack({ components: [scene, scr], shot: 'zoom', screen: true })
  assert.deepEqual(ids(r), ['zzz-zoom'])
  assert.match(r.picks[0].why, /made for screen recordings/)
  const rb = suggestStack({ components: [scene, both], shot: 'zoom', screen: true })
  assert.deepEqual(ids(rb), ['mmm-zoom'])
  assert.match(rb.picks[0].why, /fits screen recordings and scenes/)
  // scope decides, not a tag: a scene component with a stray screen tag gets no bonus
  const stray = { ...base, id: 'zzz-stray', scope: 'scene', tags: ['screen'] }
  assert.deepEqual(ids(suggestStack({ components: [scene, stray], shot: 'zoom', screen: true })), ['aaa-zoom'])
  // on the real catalog, --screen never lowers the share of screen-fit components in the stack
  const share = (screen) => {
    const rr = suggestStack({ components, shot: 'the terminal zooms to the build result', screen })
    return rr.picks.filter((p) => inScreen(byId.get(p.id))).length
  }
  assert.ok(share(true) >= share(false))
  assert.ok(share(true) >= 3)
})

test('the word screen in a shot matches components made for screen recordings, not every one scoped both', () => {
  const base = { rule: 'ok', numbers: [], desc: '', cat: 'lens' }
  const scr = { ...base, id: 'frame-a', name: 'Window frame', scope: 'screen', tags: ['screen'] }
  const both = { ...base, id: 'glow-b', name: 'Glow', scope: 'both', tags: ['screen'] }
  const scene = { ...base, id: 'lens-c', name: 'Anamorphic', scope: 'scene', tags: [] }
  assert.deepEqual(matchScore(scr, words('the screen')).score, 2)
  assert.deepEqual(matchScore(both, words('the screen')).score, 0)
  assert.deepEqual(matchScore(scene, words('the screen')).score, 0)
  // other tags still match as words
  assert.deepEqual(matchScore({ ...both, tags: ['shorts', 'screen'] }, words('a shorts caption')).hit, ['short'])
  // on the real catalog a shot that only says screen picks nothing scoped both unless its own name or desc says so
  for (const p of suggestStack({ components, shot: 'the screen' }).picks) {
    const c = byId.get(p.id)
    assert.ok(c.scope === 'screen' || words(`${c.name} ${c.id} ${c.desc}`).includes('screen'), `${c.id} (${c.scope})`)
  }
})

test('a pick whose numbers include an unverified one says so in its why', () => {
  const base = { rule: 'ok', desc: '', cat: 'camera', name: 'Zoom', scope: 'screen', tags: ['screen'] }
  const weak = { ...base, id: 'weak-zoom', numbers: [{ v: 'dead zone size', src: 'no number published', tag: 'UNVERIFIED' }] }
  const firm = { ...base, id: 'firm-zoom', cat: 'lens', numbers: [{ v: '0.35 s', src: 'Cap', tag: 'MEASURED' }] }
  const r = suggestStack({ components: [weak, firm], shot: 'zoom' })
  const why = Object.fromEntries(r.picks.map((p) => [p.id, p.why]))
  assert.match(why['weak-zoom'], /numbers unverified/)
  assert.doesNotMatch(why['firm-zoom'], /unverified/)
  const rp = suggestStack({ components: [weak, firm], shot: 'zoom', pick: ['weak-zoom'] })
  assert.match(rp.picks[0].why, /numbers unverified/)
})

test('--pick checks an unknown id and a clash, and says why', () => {
  const unknown = suggestStack({ components, shot: 'zoom', pick: ['no-such-thing', 'punch-in-2x'] })
  assert.match(unknown.problems[0], /unknown id "no-such-thing"/)
  assert.deepEqual(unknown.picks, [])
  const cams = components.filter((c) => c.cat === 'camera').slice(0, 2).map((c) => c.id)
  const clash = suggestStack({ components, shot: 'zoom', pick: cams })
  assert.equal(clash.problems.length, 1)
  assert.match(clash.problems[0], new RegExp(`picks ${cams[0]} and ${cams[1]} clash`))
})

test('the command saves a draft recipe that loads, keeps the shot and has a prompt', async () => {
  const w = world()
  assert.equal(await w.run(['the terminal zooms to the build result', '--screen']), 0)
  const text = w.outs.join('\n')
  assert.match(text, /^Channel: agent-devlog \(default, not in a video folder\)/)
  assert.match(text, /Stack, \d+ components:/)
  assert.match(text, /made for screen recordings/)
  const m = text.match(/Next: yt motion prompt (\S+)/)
  assert.ok(m, text)
  const { recipes, problems } = loadRecipes(w.lib, new Set(components.map((c) => c.id)))
  assert.deepEqual(problems, [])
  const r = recipes.find((x) => x.id === m[1])
  assert.equal(r.status, 'draft')
  assert.equal(r.shot, 'the terminal zooms to the build result')
  assert.ok(r.components.length >= 3)
  assert.equal(r.prompt, promptOf(r, components).text)
  // a second run with the same sentence keeps the first draft
  w.outs.length = 0
  assert.equal(await w.run(['the terminal zooms to the build result']), 0)
  assert.match(w.outs.join('\n'), new RegExp(`Next: yt motion prompt ${m[1]}-2`))
  // and the recipes command marks drafts
  w.outs.length = 0
  assert.equal(await libraryMain('recipes', [], { dir: w.lib, cwd: tmpdir(), env: {}, out: (s) => w.outs.push(s), err: () => {} }), 0)
  assert.match(w.outs.join('\n'), /\(draft\)/)
})

test('the command refuses bad input and writes nothing', async () => {
  const w = world()
  const before = existsSync(join(w.lib, 'recipes')) ? loadRecipes(w.lib).recipes.length : 0
  assert.equal(await w.run([]), 1)
  assert.equal(await w.run(['the and of']), 1)
  assert.match(w.errs.at(-1), /no words to match/)
  assert.equal(await w.run(['zoom', '--pick', 'nope']), 1)
  assert.match(w.errs.at(-1), /unknown id "nope".*Nothing was saved/)
  assert.equal(await w.run(['zoom', '--wat', 'x']), 1)
  assert.equal(await w.run(['qqqzzz xyzzy']), 1)
  assert.match(w.errs.at(-1), /nothing in the library matches/)
  const after = existsSync(join(w.lib, 'recipes')) ? loadRecipes(w.lib).recipes.length : 0
  assert.equal(after, before)
})

test('references return the winning scrub and source without saving a draft', async () => {
  const w = world()
  const video = mkdtempSync(join(tmpdir(), 'motion-references-video-'))
  writeFileSync(join(video, 'video.json'), JSON.stringify({ slug: 's', title: 'T' }))
  const before = loadRecipes(w.lib).recipes.map((recipe) => recipe.id)
  const query = 'show what changed between two aligned before and after captures'
  assert.equal(await w.run([query, '--references'], { cwd: video }), 0, w.errs.join('\n'))
  assert.match(w.outs[1], /^  before-after-scrub:/)
  assert.match(w.outs.join('\n'), /Rule warning:.*transition budget/)
  assert.match(w.outs.join('\n'), /before-after-slider-scrub\.mp4/)
  assert.ok(w.outs.filter((line) => /^  [a-z]/.test(line)).length <= 3)
  assert.equal(existsSync(join(video, 'motion-drafts')), false)
  assert.equal(existsSync(join(video, 'motion.json')), false)
  assert.equal(await w.run([query, '--references']), 0)
  assert.deepEqual(loadRecipes(w.lib).recipes.map((recipe) => recipe.id), before)
  assert.equal(await w.run([query, '--references', '--pick', 'before-after-scrub']), 1)
  assert.match(w.errs.at(-1), /--references and --pick/)
})

test('references list all approved index sources and search their examples', async () => {
  const w = world()
  assert.equal(await w.run(['--references']), 0, w.errs.join('\n'))
  assert.match(w.outs.join('\n'), /338 upstream references/)
  assert.match(w.outs.join('\n'), /Video Shotcraft \(124\)/)
  assert.match(w.outs.join('\n'), /Motionmaxxing \(16\)/)
  assert.match(w.outs.join('\n'), /iArt Motion Skills \(56\)/)
  assert.match(w.outs.join('\n'), /Garden Motion Showreel \(43\)/)
  assert.match(w.outs.join('\n'), /Lemo-Opuscar \(99\)/)
  for (const [shot, expected] of [
    ['scroll brake stops at a changelog entry', /Preview: Changelog Scroll Brake: https:\/\/vincentwei1021\.github\.io/],
    ['compare two versions anonymously with synchronized playback', /scripts\/blind_review\.py/],
    ['animate a map route with geographic continuity', /iart-ai\/map-animation-skills\/blob\//],
    ['cartoon with rubber hose limbs', /lemomo-ai\.github\.io\/lemo-opuscar\/styles\/rubber-hose\//],
    ['three marked pieces assemble into one object', /^  concept-morph:/m],
    ['pixel sprite walks behind foreground cover in a 3D pixel art diorama', /styles\/pixel-diorama\.md/],
    ['one continuous drawn line transforms from a boundary into a connection', /styles\/one-line\.md/],
  ]) {
    w.outs.length = 0
    assert.equal(await w.run([shot, '--references']), 0, w.errs.join('\n'))
    assert.match(w.outs.join('\n'), expected)
  }
  assert.equal(loadRecipes(w.lib).recipes.length, 0)
})

test('the Paper Pop-up Book reference resolves to the local fold and retains both examples', async () => {
  const w = world()
  assert.equal(await w.run(['paper pop-up book hinge fold', '--references']), 0, w.errs.join('\n'))
  assert.match(w.outs[1], /^  paper-hinge-unfold:/)
  const text = w.outs.join('\n')
  assert.match(text, /paper-bridge-ab\.[a-z0-9]+\/review\/B\.mp4/i)
  assert.match(text, /lemomo-ai\.github\.io\/lemo-opuscar\/styles\/paper-popup\//)
  assert.doesNotMatch(text, /  lemo-paper-popup \(/)
})

test('in a video folder it reads the video channel, and an unknown channel is refused', async () => {
  const w = world()
  const video = mkdtempSync(join(tmpdir(), 'motion-suggest-video-'))
  writeFileSync(join(video, 'video.json'), JSON.stringify({ slug: 's', title: 'T', pitch: { id: 's-1' }, channel: 'story', paths: { output: join(video, 'out') } }))
  assert.equal(await w.run(['the terminal zooms to the build result'], { cwd: video }), 0)
  assert.match(w.outs.join('\n'), /^Channel: story\n/)
  writeFileSync(join(video, 'video.json'), JSON.stringify({ slug: 's', title: 'T', pitch: { id: 's-1' }, channel: 'nope', paths: { output: join(video, 'out') } }))
  assert.equal(await w.run(['zoom'], { cwd: video }), 1)
  assert.match(w.errs.at(-1), /not a known channel/)
})

test('in a video folder the draft is written into the video folder, not the library', async () => {
  const w = world()
  const video = mkdtempSync(join(tmpdir(), 'motion-suggest-video-'))
  writeFileSync(join(video, 'video.json'), JSON.stringify({ slug: 's', title: 'T', pitch: { id: 's-1' }, paths: { output: join(video, 'out') } }))
  const libBefore = existsSync(join(w.lib, 'recipes')) ? loadRecipes(w.lib).recipes.length : 0
  assert.equal(await w.run(['the terminal zooms to the build result'], { cwd: video }), 0)
  const id = w.outs.join('\n').match(/Next: yt motion prompt (\S+)/)[1]
  const after = existsSync(join(w.lib, 'recipes')) ? loadRecipes(w.lib).recipes.length : 0
  assert.equal(after, libBefore)
  assert.ok(existsSync(join(video, 'motion-drafts', 'recipes', `${id}.json`)))
  assert.match(w.outs.join('\n'), new RegExp(`in ${join(video, 'motion-drafts').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
  // the follow-up commands find it from the video folder
  const o2 = []
  const ctx = { dir: w.lib, cwd: video, env: {}, out: (x) => o2.push(x), err: (x) => o2.push(x) }
  assert.equal(await libraryMain('prompt', [id], ctx), 0, o2.join('\n'))
  assert.equal(await libraryMain('recipes', [], ctx), 0)
  assert.match(o2.join('\n'), /\(draft\)/)
  assert.equal(await libraryMain('use', [id], ctx), 0, o2.join('\n'))
})

test('the motion command routes suggest and lists it in the usage', () => {
  const lib = mkdtempSync(join(tmpdir(), 'motion-suggest-spawn-'))
  copyLibrary(lib)
  const env = { ...process.env, YT_MOTION_LIBRARY: lib }
  const motion = join(import.meta.dirname, '..', 'motion.mjs')
  const r = spawnSync(process.execPath, [motion, 'suggest', 'the terminal zooms to the build result', '--screen'], { encoding: 'utf8', env, cwd: lib })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /Next: yt motion prompt draft-/)
  const bad = spawnSync(process.execPath, [motion, 'wat'], { encoding: 'utf8', env, cwd: lib })
  assert.match(bad.stderr, /yt motion suggest/)
})
