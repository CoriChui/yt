import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'
import { scoutArgsError } from '../lib/dispatch.mjs'

const skillsDir = join(FOUNDATION_ROOT, 'skills')
const commandsDir = join(FOUNDATION_ROOT, 'commands')
// A skill folder that git ignores (a copy someone fetched by hand) is not ours to hold to these rules.
const ignored = dir => { try { execFileSync('git', ['-C', FOUNDATION_ROOT, 'check-ignore', '-q', `skills/${dir}/`]); return true } catch { return false } }
// skills/ holds what loads on its own when relevant (knowledge and procedures); commands/ holds the owner gates, typed only.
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

// The sort (workspace/features/command-skills/spec.md): a procedure loads on its own, an owner gate is typed.
const GATES = ['idea', 'hook', 'candidates', 'packaging', 'memes', 'verdict', 'shipped']
const PROCEDURES = ['build', 'paper-edit', 'moments', 'record-prep', 'script', 'scenario', 'voiceover', 'music', 'sfx', 'shorts', 'start', 'after-publish', 'overnight']

test('the owner gates are commands and the procedures and knowledge are skills', () => {
  const cmds = commands.map(c => c.name).sort()
  assert.deepEqual(cmds, [...GATES].sort())
  const names = skills.map(s => s.name)
  for (const n of [...PROCEDURES, 'story-principles', 'video-qa']) assert.ok(names.includes(n), `missing skills/${n}`)
})

for (const n of PROCEDURES) {
  test(`skills/${n} keeps its arguments and is not typed-only`, () => {
    const t = skills.find(s => s.name === n).text
    const hint = frontmatter(t)['argument-hint']
    if (hint) assert.ok(t.includes('$ARGUMENTS'), `${n} has an argument-hint but never reads $ARGUMENTS`)
    else assert.ok(!t.includes('$ARGUMENTS'))
    assert.doesNotMatch(t, /disable-model-invocation/)
  })
}

const agentsDir = join(FOUNDATION_ROOT, 'agents')
for (const name of ['editor', 'video-qa', 'critic', 'motion-designer', 'sound-designer', 'analyst', 'moments-miner', 'script-writer', 'beat-checker', 'scenario-writer', 'scenario-checker', 'spoken-judge', 'judge', 'refs-finder', 'refs-coder']) {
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

test('every agent a skill names has a file in agents/', () => {
  for (const n of readdirSync(join(FOUNDATION_ROOT, 'skills'))) {
    const f = join(FOUNDATION_ROOT, 'skills', n, 'SKILL.md')
    if (!existsSync(f)) continue
    for (const m of readFileSync(f, 'utf8').matchAll(/agents\/([a-z-]+)\.md/g)) {
      assert.ok(existsSync(join(FOUNDATION_ROOT, 'agents', `${m[1]}.md`)), `skills/${n} names agents/${m[1]}.md, which is missing`)
    }
  }
})

test('music and sfx launch the sound-designer agent and never pick', () => {
  for (const n of ['music', 'sfx']) {
    const t = readFileSync(join(FOUNDATION_ROOT, 'skills', n, 'SKILL.md'), 'utf8')
    assert.match(t, /yt:sound-designer/)
  }
  const a = readFileSync(join(agentsDir, 'sound-designer.md'), 'utf8')
  assert.match(a, /Never write `cut\.json`/)
})

test('the script writer writes the draft and never the cut, and never picks', () => {
  const a = readFileSync(join(agentsDir, 'script-writer.md'), 'utf8')
  assert.match(a, /Never write `cut\.json`/)
  assert.match(a, /voice-draft\.json/)
  assert.match(a, /yt voice bank --part/)
  const fm = frontmatter(a)
  assert.equal(fm.model, 'opus')
  assert.equal(fm.effort, 'high')
  const t = skills.find(s => s.name === 'script').text
  assert.match(t, /yt voice sheet/)
  assert.match(t, /free/)
})

test('the scenario writer writes the scenario and never the cut; the checker never edits', () => {
  const w = readFileSync(join(agentsDir, 'scenario-writer.md'), 'utf8')
  assert.match(w, /Never `cut\.json`/)
  assert.match(w, /scenario\.md/)
  assert.deepEqual([frontmatter(w).model, frontmatter(w).effort, frontmatter(w).effortMax], ['opus', 'high', 'xhigh'])
  const c = readFileSync(join(agentsDir, 'scenario-checker.md'), 'utf8')
  assert.match(c, /never edit/i)
  assert.match(c, /flow\/scenario-check\.json/)
  assert.deepEqual([frontmatter(c).model, frontmatter(c).effort], ['opus', 'high'])
  const s = skills.find((x) => x.name === 'scenario').text
  assert.match(s, /yt:scenario-checker/)
  assert.match(s, /effort `xhigh`/)
  assert.match(s, /flow\/scenario-approved\.json/)
})

test('the judge scores cold, writes both files, never picks, and every option step sends it', () => {
  const j = readFileSync(join(agentsDir, 'judge.md'), 'utf8')
  const fm = frontmatter(j)
  assert.match(fm.description, /do not do this work yourself/)
  assert.match(fm.description, /never the writer's reasoning/)
  assert.deepEqual([fm.model, fm.effort], ['opus', 'medium'])
  for (const w of ['judge/<step>.json', 'rules/<step>.json', 'yt rules judgment <step> --stamp', 'Never pick', 'dropped', 'rewritten']) assert.ok(j.includes(w) || j.toLowerCase().includes(w.toLowerCase()), w)
  const read = (p) => readFileSync(join(FOUNDATION_ROOT, p), 'utf8')
  for (const [p, step] of [['commands/candidates.md', 'packaging'], ['commands/hook.md', 'hook'], ['commands/idea.md', 'idea'], ['docs/how-to/pick-a-voice-style.md', 'style'], ['skills/script/SKILL.md', 'script'], ['skills/paper-edit/SKILL.md', 'storyboard'], ['skills/music/SKILL.md', 'music'], ['skills/sfx/SKILL.md', 'sfx'], ['skills/shorts/SKILL.md', 'shorts']]) {
    const t = read(p)
    assert.match(t, /`yt:judge` agent/, p)
    assert.ok(t.includes(`yt rules judgment ${step}`), `${p} names yt rules judgment ${step}`)
  }
})

test('after-publish hands the reading to the analyst agent and never edits config itself', () => {
  const t = skills.find(s => s.name === 'after-publish').text
  assert.match(t, /analyst agent/)
  const a = readFileSync(join(agentsDir, 'analyst.md'), 'utf8')
  assert.match(a, /yt measure --label/)
  assert.match(a, /Never edit `config\/defaults\.json`/)
})

// When a skill and an agent cover the same work, the agent wins: the skill's description sends the work to the
// agent, and the agent's description says to delegate. Otherwise the lead can load the skill and do the job inline.
const AGENT_OWNS = {
  music: 'sound-designer',
  sfx: 'sound-designer',
  moments: 'moments-miner',
  script: 'script-writer',
  scenario: 'scenario-writer',
  'after-publish': 'analyst',
  'motion-craft': 'motion-designer',
  '3d': 'motion-designer',
  'video-qa': 'video-qa',
}
for (const [skill, agent] of Object.entries(AGENT_OWNS)) {
  test(`skills/${skill} sends its work to the ${agent} agent, and the agent says to delegate`, () => {
    const sd = frontmatter(readFileSync(join(skillsDir, skill, 'SKILL.md'), 'utf8')).description
    assert.match(sd, new RegExp(`yt:${agent} agent`))
    assert.match(sd, /Never do this work inline|never (builds|runs)/)
    const ad = frontmatter(readFileSync(join(FOUNDATION_ROOT, 'agents', `${agent}.md`), 'utf8')).description
    assert.match(ad, /do not do this work yourself/)
  })
}
