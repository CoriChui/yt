import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { TOOLS, helpText } from '../lib/dispatch.mjs'
import { buildSteps } from '../../roughcut/build.mjs'
import { RULES } from '../../roughcut/lib/qa-waivers.mjs'
import { STORY_RULES } from '../../roughcut/lib/story.mjs'

const { config } = loadConfig(null)
const stepNames = buildSteps('/x/cut.json', { config, root: '/x', final: true, all: true, resolve: true }).map(s => s.name)
const knownIds = new Set([...stepNames, ...STORY_RULES, ...RULES])

// Brackets that name something outside yt: each maps to a file that must exist and a string it must hold.
const decide = ['hooks/lib/decide.mjs']
const ALIASES = {
  'commit hook': [decide[0], 'commitSpecs'],
  'hook: raw folders': [decide[0], 'rawDirs'],
  'hook: visible browser': [decide[0], 'visible browser'],
  'hook: uploads denied': [decide[0], 'denyCommands'],
  'hook: publish denied': [decide[0], 'denyCommands'],
  'git push asks': [decide[0], 'push'],
  'hook: heavy jobs while recording': [decide[0], 'heavyCommands'],
  'hook: agent context': ['hooks/lib/agent-context.mjs', 'WARN_AT'],
  'hook: big pictures': ['hooks/lib/image-gate.mjs', 'MAX_PIXELS'],
  'line vs picture': ['tools/roughcut/build.mjs', "name: 'picture'"],
  'yt tokens shows the folder': ['tools/tokens/tokens.mjs', 'handoff'],
}

const read = f => readFileSync(join(FOUNDATION_ROOT, f), 'utf8')
const aliasOk = name => {
  const a = ALIASES[name]
  return !!a && existsSync(join(FOUNDATION_ROOT, a[0])) && read(a[0]).includes(a[1])
}
const subOf = (tool, word) => {
  const entry = TOOLS[tool]
  if (typeof entry !== 'string') return false
  return helpText(entry).includes(`yt ${tool} ${word}`)
}

export function bracketsIn(text) {
  const out = []
  for (const line of text.split('\n')) {
    for (const m of line.matchAll(/\[([^\]\n]+)\](?!\()/g)) {
      const b = m[1].trim()
      if (b === '' || b === 'x') continue
      out.push(b)
    }
  }
  return out
}

export function resolves(bracket) {
  if (aliasOk(bracket)) return true
  const parts = bracket.split(/,| and /).map(p => p.trim()).filter(Boolean)
  let lastTool = null
  let lastColon = false
  for (const part of parts) {
    if (aliasOk(part)) continue
    let m
    if ((m = part.match(/^QA (.+)$/))) {
      // a QA name may be one rule or a family of them, as a waiver may ("privacy" covers privacy-leak)
      const name = m[1].trim().split(/\s+/).join('-')
      if (!RULES.some(r => r === name || r.startsWith(`${name}-`))) return false
    } else if ((m = part.match(/^\/yt:([\w-]+)$/))) {
      if (!existsSync(join(FOUNDATION_ROOT, 'commands', `${m[1]}.md`)) && !existsSync(join(FOUNDATION_ROOT, 'skills', m[1], 'SKILL.md'))) return false
    } else if ((m = part.match(/^yt ([\w-]+)(.*)$/))) {
      const tool = m[1]
      if (!Object.hasOwn(TOOLS, tool)) return false
      const [head, ...after] = m[2].split(':')
      const sub = head.trim()
      if (sub) {
        if (/\s/.test(sub) || !subOf(tool, sub)) return false
      }
      if (after.length) {
        const id = after.join(':').trim()
        if (!knownIds.has(id)) return false
      }
      lastTool = tool
      lastColon = after.length > 0
    } else {
      // a bare part belongs to the last yt part
      if (!lastTool) return false
      if (lastColon && knownIds.has(part)) continue
      if (/\s/.test(part) || !subOf(lastTool, part)) return false
    }
  }
  return parts.length > 0
}

test('every add() id in story.mjs is in STORY_RULES', () => {
  const src = readFileSync(join(FOUNDATION_ROOT, 'tools/roughcut/lib/story.mjs'), 'utf8')
  const ids = new Set([...src.matchAll(/add\('([a-z-]+)'/g)].map(m => m[1]))
  assert.deepEqual([...ids].filter(id => !STORY_RULES.includes(id)), [])
})

test('the resolver refuses what does not exist', () => {
  assert.equal(resolves('yt frob'), false)
  assert.equal(resolves('yt cut lnt'), false)
  assert.equal(resolves('yt build: nosuchrule'), false)
  assert.equal(resolves('QA nosuch'), false)
  assert.equal(resolves('/yt:nosuch'), false)
  assert.equal(resolves('some hook'), false)
})

test('the resolver accepts the forms AGENTS.md uses', () => {
  for (const b of ['yt cut lint, preview and timeline', 'yt build: honesty, line vs picture', 'QA loudness step', '/yt:hook', 'commit hook, yt doctor', 'hook: publish denied, git push asks', 'yt packaging check, QA privacy']) {
    assert.equal(resolves(b), true, b)
  }
})

const channelRules = existsSync(join(FOUNDATION_ROOT, 'channels'))
  ? readdirSync(join(FOUNDATION_ROOT, 'channels')).map(id => `channels/${id}/rules.md`).sort()
  : []

for (const file of ['AGENTS.md', 'skills/story-principles/creator-rules.md', ...channelRules]) {
  test(`every bracket in ${file} names a yt command, a rule id or a known hook`, t => {
    const path = join(FOUNDATION_ROOT, file)
    if (!existsSync(path)) {
      assert.notEqual(file, 'AGENTS.md', 'AGENTS.md must exist')
      return t.skip(`${file} does not exist yet`)
    }
    assert.deepEqual(bracketsIn(readFileSync(path, 'utf8')).filter(b => !resolves(b)), [])
  })
}
