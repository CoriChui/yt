import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'

const skillsDir = join(FOUNDATION_ROOT, 'skills')
// Upstream skills (the Remotion usage skills) are installed into skills/ but ignored by git: not ours to hold to these rules.
const ignored = dir => { try { execFileSync('git', ['-C', FOUNDATION_ROOT, 'check-ignore', '-q', `skills/${dir}/`]); return true } catch { return false } }
const skills = readdirSync(skillsDir, { withFileTypes: true })
  .filter(d => d.isDirectory() && !ignored(d.name))
  .map(d => ({ dir: d.name, text: readFileSync(join(skillsDir, d.name, 'SKILL.md'), 'utf8') }))

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/)
  if (!m) return null
  return Object.fromEntries(m[1].split('\n').map(l => l.match(/^([\w-]+):\s*(.*)$/)).filter(Boolean).map(x => [x[1], x[2]]))
}

const recipes = execFileSync(join(FOUNDATION_ROOT, 'scout', 'bin', 'scout'), ['--summary'], { encoding: 'utf8' }).trim().split(/\s+/)

// Knowledge skills load when relevant; every other skill is a stage the owner types.
const KNOWLEDGE = ['story-principles', 'video-qa']
// Words from episode 1's own subject, built from parts so this file never holds them whole.
const EPISODE_WORDS = [['bal', 'loon'], ['n', 'es'], ['cart', 'ridge'], ['ghi', 'dra'], ['mes', 'en']].map(p => p.join(''))

// Recipes that send messages or run unattended. No skill may call them.
const NEVER = ['dev', 'once', 'digest', 'weekly']

test('the scout skills exist', () => {
  const names = skills.map(s => s.dir)
  for (const n of ['scout', 'outliers', 'check-idea', 'verdict', 'suggest', 'made', 'shipped']) assert.ok(names.includes(n), `missing skills/${n}`)
})

for (const { dir, text } of skills) {
  test(`skills/${dir} has name and description; a stage skill is typed only, a knowledge skill stays quiet outside video work`, () => {
    const fm = frontmatter(text)
    assert.ok(fm, 'no frontmatter')
    assert.equal(fm.name, dir)
    assert.ok(fm.description && fm.description.length > 10, 'description missing')
    if (KNOWLEDGE.includes(dir)) {
      assert.notEqual(fm['disable-model-invocation'], 'true', 'a knowledge skill loads when relevant')
      assert.match(fm.description, /yt video folder/, 'the description keeps it to video work')
    } else assert.equal(fm['disable-model-invocation'], 'true')
  })

  test(`skills/${dir} reads like a person wrote it and names no episode-1 game`, () => {
    assert.deepEqual(findEmDashes(text), [])
    assert.deepEqual(findBannedWord(text), [])
    for (const w of EPISODE_WORDS) assert.ok(!new RegExp(`\\b${w}\\b`, 'i').test(text), `names ${w}`)
  })

  test(`skills/${dir} only names scout recipes that exist`, () => {
    for (const [, recipe] of text.matchAll(/yt scout ([a-z][\w-]*)/g)) {
      assert.ok(recipes.includes(recipe), `yt scout ${recipe} is not a scout recipe`)
      assert.ok(!NEVER.includes(recipe), `yt scout ${recipe} must not be called from a skill`)
    }
  })
}

test('the build stage skill and the knowledge skills exist', () => {
  const names = skills.map(s => s.dir)
  for (const n of ['build', 'story-principles', 'video-qa', 'record-prep', 'moments', 'paper-edit']) assert.ok(names.includes(n), `missing skills/${n}`)
})

const agentsDir = join(FOUNDATION_ROOT, 'agents')
for (const name of ['editor', 'video-qa', 'critic']) {
  test(`agents/${name} has a name and a description and no hooks or permission fields`, () => {
    const text = readFileSync(join(agentsDir, `${name}.md`), 'utf8')
    const fm = frontmatter(text)
    assert.ok(fm, 'no frontmatter')
    assert.equal(fm.name, name)
    assert.ok(fm.description && fm.description.length > 20)
    for (const k of ['hooks', 'permissionMode', 'permissions']) assert.ok(!(k in fm), `${k}: plugin agents ignore it, so no guardrail may rely on it`)
    assert.deepEqual(findEmDashes(text), [])
    assert.deepEqual(findBannedWord(text), [])
  })
}
