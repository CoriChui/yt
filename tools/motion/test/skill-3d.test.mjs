// The 3D skill (skills/3d/) describes real code: every repo file it names exists (a <placeholder> must match a real
// entry), every stage function and framework name it teaches is really exported or defined, every CLI flag and QA rule
// it names exists, it names nothing outside the repo, and its text follows the outward text rules.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { pathToFileURL } from 'node:url'

import { FOUNDATION_ROOT, runtimeName } from '../../core/lib/foundation.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'
import { RULES } from '../../roughcut/lib/qa-waivers.mjs'

const skillDir = path.join(FOUNDATION_ROOT, 'skills', '3d')
const at = (...p) => path.join(FOUNDATION_ROOT, ...p)
const read = (...p) => fs.readFileSync(at(...p), 'utf8')
const docs = () => fs.readdirSync(skillDir).filter(f => f.endsWith('.md')).sort().map(f => ({ f, text: fs.readFileSync(path.join(skillDir, f), 'utf8') }))
const spans = text => [...text.matchAll(/`([^`\n]+)`/g)].map(m => m[1])
// top-level folders of this repo; a code span that starts with one of them is a repo path
const ROOTS = ['tools', 'docs', 'skills', 'config', 'schema', 'bin', 'commands', 'agents', 'hooks', 'templates', 'workspace']
const repoPath = new RegExp(`^(${ROOTS.join('|')})/[\\w./<>-]*$`)

/** Does a repo path exist? A segment with <placeholders> matches any real entry of that shape, at least one must. */
function pathExists(rel) {
  const segs = rel.replace(/\/$/, '').split('/')
  const walk = (dir, i) => {
    if (i === segs.length) return true
    const seg = segs[i]
    if (!seg.includes('<')) return fs.existsSync(path.join(dir, seg)) && walk(path.join(dir, seg), i + 1)
    const re = new RegExp(`^${seg.split(/<[^>]*>/).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+')}$`)
    let names = []
    try { names = fs.readdirSync(dir) } catch { return false }
    return names.filter(n => re.test(n)).some(n => walk(path.join(dir, n), i + 1))
  }
  return walk(FOUNDATION_ROOT, 0)
}

/** The names window.ThreeStage really exports, by running the stage in a bare window (it touches THREE only inside its functions). */
function stageExports() {
  const ctx = { window: { THREE: {} } }
  vm.runInNewContext(read('tools/motion/hf/_shared/three-stage.js'), ctx)
  return new Set(Object.keys(ctx.window.ThreeStage))
}

test('skills/3d has a SKILL.md and it names the core files of the 3D work', () => {
  assert.ok(fs.existsSync(path.join(skillDir, 'SKILL.md')), 'no skills/3d/SKILL.md')
  const all = docs().map(d => d.text).join('\n')
  for (const f of ['tools/motion/hf/_shared/three-stage.js', 'tools/motion/hf/IntoTheScreen/scene.mjs', 'tools/motion/lib/hf-shot.mjs', 'tools/motion/lib/hf.mjs', 'docs/how-to/make-a-motion-scene.md']) {
    assert.ok(all.includes(f), `the skill never names ${f}`)
  }
})

test('the placeholder path check matches real entries only', () => {
  assert.ok(pathExists('tools/motion/hf/<Scene>/scene.mjs'))
  assert.ok(pathExists('tools/motion/hf/IntoTheScreen/'))
  assert.ok(!pathExists('tools/motion/hf/<Scene>/nope.mjs'))
  assert.ok(!pathExists('tools/nope/<x>/scene.mjs'))
})

test('every repo file and link the skill names exists', () => {
  let seen = 0
  for (const { f, text } of docs()) {
    for (const span of spans(text).filter(s => repoPath.test(s))) {
      seen++
      assert.ok(pathExists(span), `${f}: ${span} does not exist`)
    }
    for (const [, link] of text.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(link)) continue
      seen++
      assert.ok(fs.existsSync(path.join(skillDir, link)), `${f}: link ${link} does not exist`)
    }
  }
  assert.ok(seen >= 10, `only ${seen} references found; the check is not reading the skill`)
})

test('every stage function the skill names (ThreeStage.x or S.x) is one the stage exports', () => {
  const exported = stageExports()
  assert.ok(exported.has('push') && exported.size > 15, 'the stage exports were not read')
  let seen = 0
  for (const { f, text } of docs()) {
    for (const [, name] of text.matchAll(/(?<![\w.])(?:ThreeStage|S)\.([A-Za-z_]\w*)/g)) {
      seen++
      assert.ok(exported.has(name), `${f}: ThreeStage.${name} is not in the stage`)
    }
  }
  assert.ok(seen >= 10, `only ${seen} stage names found`)
})

test('the framework names the skill teaches are real exports or definitions', async () => {
  const mod = rel => import(pathToFileURL(at(rel)).href)
  const shared = {
    'tools/motion/hf/_shared/stage.mjs': await mod('tools/motion/hf/_shared/stage.mjs'),
    'tools/motion/hf/_shared/three.mjs': await mod('tools/motion/hf/_shared/three.mjs'),
    'tools/motion/hf/_shared/clip.mjs': await mod('tools/motion/hf/_shared/clip.mjs'),
  }
  const exportedBy = name => Object.entries(shared).find(([, m]) => typeof m[name] === 'function')?.[0]
  const all = docs().map(d => d.text).join('\n')
  // the names a scene author is told to use, and where each must live
  for (const name of ['page', 'vendor', 'threeFiles', 'threeHead', 'clipFrames']) {
    assert.ok(all.includes(name), `the skill no longer teaches ${name}; drop it from this list`)
    assert.ok(exportedBy(name), `${name} is not exported by any _shared module`)
  }
  const scene = await mod('tools/motion/hf/IntoTheScreen/scene.mjs')
  assert.equal(typeof scene.build, 'function', 'IntoTheScreen has no build export')
  assert.match(read('tools/motion/hf/IntoTheScreen/scene.mjs'), /^const DEVICES = \{/m, 'IntoTheScreen has no DEVICES map')
  assert.match(read('tools/motion/hf/IntoTheScreen/scene.mjs'), /^const script = /m, 'IntoTheScreen has no script()')
  assert.match(read('tools/motion/lib/props.mjs'), /^const HF_CHECKS = \{/m, 'props.mjs has no HF_CHECKS')
  for (const name of ['DEVICES', 'HF_CHECKS', 'script()']) assert.ok(all.includes(name), `the skill no longer names ${name}; drop it from this list`)
  // any bare call at the start of a code span is a framework function: a _shared export, or the scene's build and
  // script (both checked above)
  for (const { f, text } of docs()) {
    for (const span of spans(text)) {
      const m = span.match(/^([A-Za-z_]\w*)\(/)
      if (!m) continue
      assert.ok(['build', 'script'].includes(m[1]) || exportedBy(m[1]), `${f}: \`${span}\` calls ${m[1]}, which no _shared module exports`)
    }
  }
})

test('the CLI commands and flags the skill names exist, and each render names its motion list', () => {
  const src = read('tools/motion/render.mjs') + read('tools/motion/motion.mjs')
  const flags = new Set([...src.matchAll(/'--([a-z][\w-]*)'/g)].map(m => m[1]))
  assert.ok(flags.has('only') && flags.has('still') && flags.has('at') && flags.has('final'), `flags not read: ${[...flags]}`)
  let commands = 0
  for (const { f, text } of docs()) {
    for (const span of spans(text)) {
      if (span.startsWith('yt motion ')) {
        commands++
        assert.match(span, /^yt motion (render|check) <motion\.json>/, `${f}: \`${span}\` does not name the motion list`)
        for (const [, flag] of span.matchAll(/--([a-z][\w-]*)/g)) assert.ok(flags.has(flag), `${f}: --${flag} is not a yt motion flag`)
      } else if (/^--[a-z][\w-]*$/.test(span)) {
        assert.ok(flags.has(span.slice(2)), `${f}: ${span} is not a yt motion flag`)
      }
    }
  }
  assert.ok(commands >= 2, 'no yt motion commands found')
})

test('every QA rule the skill names is a rule the gate can raise', () => {
  const devices = [...read('tools/motion/hf/IntoTheScreen/scene.mjs').match(/const DEVICES = \{([^}]*)\}/)[1].matchAll(/'([\w-]+)'/g)].map(m => m[1])
  let seen = 0
  for (const { f, text } of docs()) {
    // a kebab-case code span is a QA rule name, unless it names a device
    for (const span of spans(text).filter(s => /^[a-z]+(-[a-z]+)+$/.test(s) && !devices.includes(s))) {
      seen++
      assert.ok(RULES.includes(span), `${f}: ${span} is not a QA rule`)
    }
  }
  assert.ok(seen >= 10, `only ${seen} rule names found`)
})

test('the skill names nothing outside the repo', () => {
  for (const { f, text } of docs()) {
    for (const [re, what] of [
      [/(^|[\s`"'(])\/(Users|private|tmp|var|home|Volumes)\//m, 'an absolute path'],
      [/(^|[\s`"'(:])~\//m, 'a home path'],
      [/Movies\/yt/, 'the owner\'s output folder'],
      [/(^|[\s`"'(])\.\.\//m, 'a path that leaves the repo'],
    ]) assert.doesNotMatch(text, re, `${f} names ${what}`)
  }
})

test('the skill reads like a person wrote it: no em-dashes, no vendor word, no runtime folder', () => {
  const folder = `.${runtimeName()}`
  for (const { f, text } of docs()) {
    assert.deepEqual(findEmDashes(text), [], `${f} has an em-dash`)
    assert.deepEqual(findBannedWord(text), [], `${f} names the vendor`)
    assert.ok(!text.toLowerCase().includes(folder.toLowerCase()), `${f} names the runtime's folder`)
  }
})

test('the HyperFrames how-to points 3D work at the skill', () => {
  assert.match(read('docs/how-to/make-a-motion-scene.md'), /skills\/3d/)
})
