import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'

const skillsDir = join(FOUNDATION_ROOT, 'skills')
const AUDIT = join(FOUNDATION_ROOT, 'workspace/features/learning-material/rules/audit.md')
const rulesText = readFileSync(join(skillsDir, 'story-principles', 'creator-rules.md'), 'utf8')

// [{ id, topic, grade, verdict, kind }] from audit.md section 1. The topic is greedy: R25 and R107 have brackets inside it.
export function auditEntries() {
  const t = readFileSync(AUDIT, 'utf8')
  return [...t.matchAll(/^R(\d+) \((.*)\)\. Grade (\w)\. (\w+)\. Kind: (\w+)\./gm)]
    .map(m => ({ id: Number(m[1]), topic: m[2], grade: m[3], verdict: m[4], kind: m[5] }))
}
const gradeOf = id => auditEntries().find(e => e.id === id).grade

const STAGES = ['Idea', 'Hook', 'Script', 'Cut', 'Shorts', 'Packaging', 'After publish']

// the lines under one "## <name>" heading
function section(name) {
  const parts = rulesText.split(/^## /m).slice(1)
  const p = parts.find(x => x.split('\n')[0].trim() === name)
  assert.ok(p, `section ${name}`)
  return p.split('\n').slice(1)
}
function stageLines() {
  const out = []
  for (const st of STAGES) {
    for (const l of section(st)) {
      const m = l.match(/^- R(\d+) \(grade ([A-D]), (ADOPT|ADAPT)\): .+/)
      if (m) out.push({ id: Number(m[1]), grade: m[2], verdict: m[3], stage: st, line: l })
    }
  }
  return out
}
const idsIn = (name, re) => section(name).map(l => l.match(re)).filter(Boolean).map(m => Number(m[1])).sort((a, b) => a - b)
const testingIds = () => idsIn('Testing', /^- R(\d+) \(grade [A-D]\): .+ Measure: .+/)
const rejectedIds = () => idsIn('Rejected', /^- R(\d+) \(grade [A-D]\): .+ Why not: .+/)

test('audit.md parses into 150 clusters', () => assert.equal(auditEntries().length, 150))

test('every ADOPT and ADAPT cluster outside Shorts has exactly one line in a stage section, at its audit grade', () => {
  const want = auditEntries().filter(e => ['ADOPT', 'ADAPT'].includes(e.verdict) && !e.topic.startsWith('shorts'))
  assert.equal(want.length, 79)
  const lines = stageLines()
  for (const e of want) {
    assert.equal(lines.filter(l => l.id === e.id).length, 1, `R${e.id}`)
    assert.equal(lines.find(l => l.id === e.id).verdict, e.verdict, `R${e.id} verdict`)
  }
  for (const l of lines) assert.equal(l.grade, gradeOf(l.id), `R${l.id} grade`)
})

test('every TEST cluster is in Testing with a measure, every REJECT in Rejected with a reason', () => {
  assert.deepEqual(testingIds(), [44, 46, 49, 54, 69, 70, 72, 111, 121, 135, 145])
  assert.deepEqual(rejectedIds(), [37, 59, 93, 98, 108, 122, 133, 141, 142, 143, 148])
  const all = auditEntries()
  for (const id of testingIds()) assert.equal(all.find(e => e.id === id).verdict, 'TEST', `R${id}`)
  for (const id of rejectedIds()) assert.equal(all.find(e => e.id === id).verdict, 'REJECT', `R${id}`)
})

test('no ALREADY cluster gets a line, and every list line has a known format and 40 words at most', () => {
  const already = new Set(auditEntries().filter(e => e.verdict === 'ALREADY').map(e => e.id))
  const known = [/^- R\d+ \(grade [A-D], (ADOPT|ADAPT)\): .+/, /^- Gap 9: .+/, /^- R\d+ \(grade [A-D]\): .+ Measure: .+/, /^- R\d+ \(grade [A-D]\): .+ Why not: .+/, /^- Shorts rules come in once/]
  for (const l of rulesText.split('\n').filter(x => x.startsWith('- '))) {
    assert.ok(known.some(re => re.test(l)), `unknown format: ${l}`)
    const m = l.match(/^- R(\d+)/)
    if (m) assert.ok(!already.has(Number(m[1])), `R${m[1]} is ALREADY`)
    assert.ok(l.split(/\s+/).length <= 40, `over 40 words: ${l}`)
  }
})

test('the sections come in order and Shorts waits', () => {
  const heads = [...rulesText.matchAll(/^## (.+)$/gm)].map(m => m[1])
  assert.deepEqual(heads, [...STAGES, 'Testing', 'Rejected'])
  assert.match(section('Shorts').join('\n'), /Shorts rules come in once the Shorts work is on main/)
  assert.match(section('Script').join('\n'), /^- Gap 9: /m)
})

test('creator-rules.md reads like a person wrote it, and SKILL.md points at it', () => {
  assert.deepEqual(findEmDashes(rulesText), [])
  assert.deepEqual(findBannedWord(rulesText), [])
  assert.match(readFileSync(join(skillsDir, 'story-principles', 'SKILL.md'), 'utf8'), /creator-rules\.md/)
})

const STAGE_OF = { idea: ['Idea'], hook: ['Hook'], candidates: ['Packaging'], packaging: ['Packaging'], build: ['Script', 'Cut'], 'after-publish': ['After publish'] }
// a stage is a command (an owner gate) or a skill (a procedure)
const STAGE_FILE = name => existsSync(join(FOUNDATION_ROOT, 'commands', `${name}.md`)) ? `commands/${name}.md` : `skills/${name}/SKILL.md`
const cmd = name => readFileSync(join(FOUNDATION_ROOT, STAGE_FILE(name)), 'utf8')
for (const [name, sections] of Object.entries(STAGE_OF)) {
  test(`${STAGE_FILE(name)} reads its section of creator-rules.md`, () => {
    const t = cmd(name)
    assert.match(t, /creator-rules\.md/)
    for (const s of sections) assert.match(t, new RegExp(`the ${s} section`))
  })
}

test('candidates asks for three truly different thumbnail concepts; packaging shows the phone-size strip', () => {
  assert.match(cmd('candidates'), /R43/)
  assert.match(cmd('packaging'), /R12/)
  assert.match(cmd('packaging'), /R88/)
})

test('channel.md holds the lane sentence, marked as a draft', () => {
  const t = readFileSync(join(FOUNDATION_ROOT, 'channels', 'agent-devlog', 'profile.md'), 'utf8')
  assert.match(t, /^## Lane$/m)
  assert.match(t, /For curious people who don't code: watch AI agents build a real game or tool from start to finish, struggles included, and see if it works\./)
  assert.match(t, /draft/i)
})

const hypothesesText = () => readFileSync(join(FOUNDATION_ROOT, 'workspace/features/creator-rules/hypotheses.md'), 'utf8')
const hypotheses = () => hypothesesText().split(/^(?=## H\d+: )/m).filter(p => /^## H\d+: /.test(p))

test('hypotheses.md holds every TEST cluster and every provisional number, each with a measure and a promote and drop rule', () => {
  const text = hypothesesText()
  for (const id of [44, 46, 49, 54, 69, 70, 72, 111, 121, 135, 145]) assert.match(text, new RegExp(`Cluster: R${id}\\b`))
  for (const k of ['promiseFirstBy', 'lixMax', 'sentenceWordsMax', 'thumbnailRepeatShare', 'outlierX', 'connectivesPer1000', 'Shorts']) assert.match(text, new RegExp(k))
  for (const h of hypotheses()) for (const f of ['Cluster:', 'Measure:', 'Data:', 'Promote if:', 'Drop if:']) assert.ok(h.includes(f), `${h.split('\n')[0]} lacks ${f}`)
  assert.ok(hypotheses().length >= 11 + 6 + 4)
  assert.match(text, /two of our videos agree/)
  assert.deepEqual(findEmDashes(text), [])
  assert.deepEqual(findBannedWord(text), [])
})
