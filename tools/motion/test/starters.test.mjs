// The starter scenes: metadata the owner alone promotes, prop checks, what build() hands the engine, and one short real
// render each (skipped with the reason when the engine or its headless Chrome is missing).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { checkEngine, renderProject, writeProject } from '../lib/hf.mjs'
import { sceneProblems } from '../lib/props.mjs'
import { listStarters, starterProblems, startersText } from '../lib/starters.mjs'
import { lookFor } from '../lib/shots.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const hfDir = path.join(here, '..', 'hf')
const NAMES = ['StarterDepth', 'StarterLight', 'StarterShader']
const made = []
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-starter-'))); made.push(d); return d }
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })

test('the three starters are listed, each unjudged with its source named; only the owner makes one judged', () => {
  const list = listStarters(hfDir)
  assert.deepEqual(list.map((s) => s.scene), NAMES)
  for (const s of list) {
    assert.deepEqual(starterProblems(s), [], s.scene)
    assert.match(s.seededFrom, /showreel 2026-11-11/)
    // an agent never sets judged: a starter that is judged must carry the owner's words
    if (s.status === 'judged') assert.ok(s.judgedBy)
  }
  assert.match(startersText(list), /^StarterDepth\s+unjudged\s+a real 3D camera move/m)
})

test('starterProblems: judged needs the owner words, and unjudged has none', () => {
  const ok = { scene: 'S', teaches: 't', seededFrom: 'f' }
  assert.deepEqual(starterProblems({ ...ok, status: 'unjudged', judgedBy: null }), [])
  assert.match(starterProblems({ ...ok, status: 'judged', judgedBy: null })[0], /judged needs judgedBy/)
  assert.match(starterProblems({ ...ok, status: 'judged-ish' })[0], /status is unjudged or judged/)
  assert.match(starterProblems({ ...ok, status: 'unjudged', judgedBy: 'x' })[0], /unjudged but judgedBy is set/)
  assert.deepEqual(starterProblems({ ...ok, status: 'judged', judgedBy: 'owner, 2026-11-21: keep it' }), [])
})

test('props: all optional, a wrong one stops with a sentence', () => {
  for (const n of NAMES) assert.deepEqual(sceneProblems(n, { seconds: 3 }), [], n)
  assert.match(sceneProblems('StarterDepth', { seconds: 3, heroColor: 'red' })[0], /^StarterDepth: heroColor is a colour written #rrggbb/)
  assert.match(sceneProblems('StarterLight', { seconds: 3, warm: '#12' })[0], /^StarterLight: warm is a colour/)
  assert.match(sceneProblems('StarterShader', { seconds: 3, first: 'nope' })[0], /^StarterShader: first is one of cross-warp-morph/)
})

const { config } = loadConfig(null)
const ctx = (extra = {}) => ({ width: 640, height: 360, fps: 30, seconds: 3, look: lookFor({ props: {} }, 'X', config.look.motion), media: {}, scratch: os.tmpdir(), ...extra })

test('build: an index.html at the shot size and length, its libraries as files, no random or clock in the page', async () => {
  for (const n of NAMES) {
    const { build } = await import(path.join(hfDir, n, 'scene.mjs'))
    const { files } = await build({}, ctx())
    const html = files['index.html']
    assert.match(html, /data-width="640" data-height="360"/, n)
    assert.match(html, /data-duration="3"/, n)
    assert.ok(files['vendor/gsap.min.js'], n)
    const page = html.replace(/<script src="[^"]*"><\/script>/g, '')
    assert.doesNotMatch(page, /Math\.random|Date\.now|requestAnimationFrame|performance\.now/, n)
    for (const f of Object.keys(files)) assert.ok(!path.isAbsolute(f) && !f.includes('..'), `${n}: ${f}`)
  }
  const { files } = await (await import(path.join(hfDir, 'StarterDepth', 'scene.mjs'))).build({}, ctx())
  assert.ok(files['vendor/three-post.min.js'].length > 100000)
  assert.ok((await (await import(path.join(hfDir, 'StarterShader', 'scene.mjs'))).build({}, ctx())).files['vendor/shader-transitions.js'].length > 100000)
})

const engine = checkEngine()
const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const skip = !engine.ok ? `HyperFrames engine not ready: ${engine.problems.join('; ')}` : ffmpeg ? false : 'ffmpeg is not installed'

/** The mean and spread (0 to 255) of a PNG's luma: a picture that is drawn has both. */
function lumaStats(png) {
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', png, '-vf', 'scale=64:36:flags=area,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 22 }).stdout
  const mean = raw.reduce((s, v) => s + v, 0) / raw.length
  const sd = Math.sqrt(raw.reduce((s, v) => s + (v - mean) ** 2, 0) / raw.length)
  return { mean, sd }
}

for (const n of NAMES) {
  test(`${n} renders a still that is drawn (not blank, not black)`, { skip, timeout: 300000 }, async () => {
    const { build } = await import(path.join(hfDir, n, 'scene.mjs'))
    const c = ctx({ width: 480, height: 270 })
    const dir = path.join(tmp(), 'p')
    writeProject(dir, (await build({}, c)).files)
    const out = path.join(tmp(), 'still.png')
    renderProject({ dir, out, width: 480, height: 270, fps: 30, seconds: 3, quality: 'draft', still: 1.2, lock: (w, f) => f() })
    const { mean, sd } = lumaStats(out)
    assert.ok(mean > 12 && mean < 245, `${n}: mean ${mean}`)
    assert.ok(sd > 8, `${n}: spread ${sd}`)
  })
}
