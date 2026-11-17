import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'
import { scoutArgsError } from '../lib/dispatch.mjs'

const skillsDir = join(FOUNDATION_ROOT, 'skills')
const commandsDir = join(FOUNDATION_ROOT, 'commands')
// A skill folder that git ignores (a copy someone fetched by hand) is not ours to hold to these rules.
const ignored = dir => { try { execFileSync('git', ['-C', FOUNDATION_ROOT, 'check-ignore', '-q', `skills/${dir}/`]); return true } catch { return false } }
// skills/ holds what loads on its own when relevant; commands/ holds the stages the owner types.
const skills = readdirSync(skillsDir, { withFileTypes: true })
  .filter(d => d.isDirectory() && !ignored(d.name))
  .map(d => ({ kind: 'skill', name: d.name, where: `skills/${d.name}`, text: readFileSync(join(skillsDir, d.name, 'SKILL.md'), 'utf8') }))
const commands = readdirSync(commandsDir, { withFileTypes: true })
  .filter(d => d.isFile() && d.name.endsWith('.md'))
  .map(d => ({ kind: 'command', name: d.name.slice(0, -3), where: `commands/${d.name}`, text: readFileSync(join(commandsDir, d.name), 'utf8') }))

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/)
  if (!m) return null
  return Object.fromEntries(m[1].split('\n').map(l => l.match(/^([\w-]+):\s*(.*)$/)).filter(Boolean).map(x => [x[1], x[2]]))
}

const recipes = execFileSync(join(FOUNDATION_ROOT, 'scout', 'bin', 'scout'), ['--summary'], { encoding: 'utf8' }).trim().split(/\s+/)

// Words from episode 1's own subject, built from parts so this file never holds them whole.
const EPISODE_WORDS = [['bal', 'loon'], ['n', 'es'], ['cart', 'ridge'], ['ghi', 'dra'], ['mes', 'en']].map(p => p.join(''))

// Recipes that send messages or run unattended. No skill may call them.
const NEVER = ['dev', 'once', 'digest', 'weekly']

test('one idea command; the five it replaced are gone', () => {
  const names = commands.map(c => c.name)
  for (const n of ['idea', 'verdict', 'shipped']) assert.ok(names.includes(n), `missing commands/${n}.md`)
  for (const n of ['scout', 'outliers', 'check-idea', 'suggest', 'made']) assert.ok(!names.includes(n), `commands/${n}.md is replaced by /yt:idea`)
})

test('a name is either a command or a skill, never both', () => {
  const skillNames = new Set(skills.map(s => s.name))
  assert.deepEqual(commands.map(c => c.name).filter(n => skillNames.has(n)), [])
})

for (const { kind, name, where, text } of [...skills, ...commands]) {
  test(`${where} has name and description; a command is typed only, a skill loads on its own but stays quiet outside video work`, () => {
    const fm = frontmatter(text)
    assert.ok(fm, 'no frontmatter')
    assert.equal(fm.name, name)
    assert.ok(fm.description && fm.description.length > 10, 'description missing')
    if (kind === 'skill') {
      assert.notEqual(fm['disable-model-invocation'], 'true', 'a typed-only stage belongs in commands/')
      assert.match(fm.description, /yt video folder/, 'the description keeps it to video work')
    } else assert.equal(fm['disable-model-invocation'], 'true', 'a command never runs unless the owner types it')
  })

  test(`${where} reads like a person wrote it and names no episode-1 game`, () => {
    assert.deepEqual(findEmDashes(text), [])
    assert.deepEqual(findBannedWord(text), [])
    for (const w of EPISODE_WORDS) assert.ok(!new RegExp(`\\b${w}\\b`, 'i').test(text), `names ${w}`)
  })

  test(`${where} only names scout recipes that exist`, () => {
    for (const [, recipe] of text.matchAll(/yt scout ([a-z][\w-]*)/g)) {
      assert.ok(recipes.includes(recipe), `yt scout ${recipe} is not a scout recipe`)
      // the scout having it is not enough: yt scout runs only the recipes it lets through
      assert.doesNotMatch(scoutArgsError([recipe, 'x']) ?? '', /not a scout recipe/, `yt scout refuses ${recipe}`)
      assert.ok(!NEVER.includes(recipe), `yt scout ${recipe} must not be called from a skill`)
    }
  })
}

test('the stage commands and the knowledge skills exist', () => {
  const cmds = commands.map(c => c.name)
  for (const n of ['build', 'record-prep', 'moments', 'paper-edit', 'memes', 'candidates']) assert.ok(cmds.includes(n), `missing commands/${n}.md`)
  const names = skills.map(s => s.name)
  for (const n of ['story-principles', 'video-qa']) assert.ok(names.includes(n), `missing skills/${n}`)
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

test('the story rubric weights add up to 100 and the skill points at it', () => {
  const text = readFileSync(join(skillsDir, 'story-principles', 'rubric.md'), 'utf8')
  const weights = [...text.matchAll(/^\| [^|]+ \| (\d+) \|/gm)].map(m => Number(m[1]))
  assert.equal(weights.length, 10)
  assert.equal(weights.reduce((a, b) => a + b, 0), 100)
  assert.deepEqual(findBannedWord(text), [])
  assert.deepEqual(findEmDashes(text), [])
  assert.match(readFileSync(join(skillsDir, 'story-principles', 'SKILL.md'), 'utf8'), /rubric\.md/)
})

test('story-principles says connectives 15 is a floor and thumbnails carry 3 to 5 words', () => {
  const t = readFileSync(join(skillsDir, 'story-principles', 'SKILL.md'), 'utf8')
  assert.match(t, /15 .*floor/)
  assert.match(t, /Thumbnails: 3 to 5 words/)
  assert.doesNotMatch(t, /3 to 6 words/)
})
