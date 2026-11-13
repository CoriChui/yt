// The 3D skill (skills/3d/) describes real code: every repo file it names exists, every ThreeStage function it names is
// one the stage exports, it names nothing outside the repo, and its text follows the outward text rules.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'

const skillDir = path.join(FOUNDATION_ROOT, 'skills', '3d')
const docs = () => fs.readdirSync(skillDir).filter(f => f.endsWith('.md')).sort().map(f => ({ f, text: fs.readFileSync(path.join(skillDir, f), 'utf8') }))
// top-level folders of this repo; a code span that starts with one of them is a repo path
const ROOTS = ['tools', 'docs', 'skills', 'config', 'schema', 'bin', 'commands', 'agents', 'hooks', 'templates', 'workspace']
const repoPath = new RegExp(`^(${ROOTS.join('|')})/[\\w./-]*$`)

/** Repo paths in code spans (placeholders like <Scene> are cut at the placeholder) and the targets of relative links. */
function references(text) {
  const out = []
  for (const [, span] of text.matchAll(/`([^`\n]+)`/g)) {
    const p = span.split('<')[0].replace(/\/$/, '')
    if (repoPath.test(span.split('<')[0])) out.push({ ref: span, file: path.join(FOUNDATION_ROOT, p) })
  }
  for (const [, link] of text.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
    if (/^[a-z]+:/i.test(link)) continue
    out.push({ ref: link, file: path.join(skillDir, link) })
  }
  return out
}

test('skills/3d has a SKILL.md and it names the core files of the 3D work', () => {
  assert.ok(fs.existsSync(path.join(skillDir, 'SKILL.md')), 'no skills/3d/SKILL.md')
  const all = docs().map(d => d.text).join('\n')
  for (const f of ['tools/motion/hf/_shared/three-stage.js', 'tools/motion/hf/IntoTheScreen/scene.mjs', 'tools/motion/lib/hf-shot.mjs', 'tools/motion/lib/hf.mjs', 'docs/how-to/make-a-motion-scene.md']) {
    assert.ok(all.includes(f), `the skill never names ${f}`)
  }
})

test('every repo file and link the skill names exists', () => {
  let seen = 0
  for (const { f, text } of docs()) {
    for (const { ref, file } of references(text)) {
      seen++
      assert.ok(fs.existsSync(file), `${f}: ${ref} does not exist`)
    }
  }
  assert.ok(seen >= 10, `only ${seen} references found; the check is not reading the skill`)
})

test('every ThreeStage function the skill names is one the stage exports', () => {
  const stage = fs.readFileSync(path.join(FOUNDATION_ROOT, 'tools/motion/hf/_shared/three-stage.js'), 'utf8')
  const exported = new Set(stage.match(/window\.ThreeStage = \{([^}]*)\}/)[1].split(',').map(s => s.trim()))
  for (const { f, text } of docs()) {
    for (const [, name] of text.matchAll(/ThreeStage\.(\w+)/g)) assert.ok(exported.has(name), `${f}: ThreeStage.${name} is not in the stage`)
  }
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

test('the skill reads like a person wrote it: no em-dashes, no vendor word', () => {
  for (const { f, text } of docs()) {
    assert.deepEqual(findEmDashes(text), [], `${f} has an em-dash`)
    assert.deepEqual(findBannedWord(text), [], `${f} names the vendor`)
  }
})

test('the HyperFrames how-to points 3D work at the skill', () => {
  assert.match(fs.readFileSync(path.join(FOUNDATION_ROOT, 'docs/how-to/make-a-motion-scene.md'), 'utf8'), /skills\/3d/)
})
