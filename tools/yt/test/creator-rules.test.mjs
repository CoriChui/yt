import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadBank, resolveId } from '../../rules/lib/bank.mjs'
import { renderCreatorRules } from '../../rules/lib/render.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'

const skillsDir = join(FOUNDATION_ROOT, 'skills')
const rulesText = readFileSync(join(skillsDir, 'story-principles', 'creator-rules.md'), 'utf8')
const bank = loadBank()
const live = () => [...bank.principles.values()].filter(p => p.status !== 'merged')
const labelOf = p => p.alias ?? p.id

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
      const m = l.match(/^- ([A-Z]{1,2}\d+) \(grade ([A-D]), (ADOPT|ADAPT)\): .+/)
      if (m) out.push({ label: m[1], grade: m[2], verdict: m[3], stage: st, line: l })
    }
  }
  return out
}
const labelsIn = (name, re) => section(name).map(l => l.match(re)).filter(Boolean).map(m => m[1])
const testingLabels = () => labelsIn('Testing', /^- ([A-Z]{1,2}\d+) \(grade [A-D]\): .+ Measure: .+/)
const rejectedLabels = () => labelsIn('Rejected', /^- ([A-Z]{1,2}\d+) \(grade [A-D]\): .+ Why not: .+/)

test('creator-rules.md is what the bank renders', () => {
  assert.equal(rulesText, renderCreatorRules(bank))
})

test('every active principle with an alias has exactly one stage line, at its stage grade and verdict', () => {
  const want = live().filter(p => p.status === 'active' && p.alias && !/^Gap /.test(p.alias) && STAGES.includes(p.stage))
  assert.ok(want.length >= 70, `${want.length} aliased active principles`)
  const lines = stageLines()
  for (const p of want) {
    assert.equal(lines.filter(l => l.label === p.alias).length, 1, p.alias)
    assert.equal(lines.find(l => l.label === p.alias).grade, p.stageGrade ?? p.evidence, `${p.alias} grade`)
    assert.equal(lines.find(l => l.label === p.alias).verdict, p.verdict, `${p.alias} verdict`)
    assert.equal(lines.find(l => l.label === p.alias).stage, p.stage, `${p.alias} stage`)
  }
})

test('every testing principle is in Testing with a measure, every rejected one in Rejected with a reason', () => {
  const want = status => live().filter(p => p.status === status).map(labelOf).sort()
  assert.deepEqual(testingLabels().sort(), want('testing'))
  assert.deepEqual(rejectedLabels().sort(), want('rejected'))
  assert.ok(testingLabels().length > 0 && rejectedLabels().length > 0)
})

test('every list line has a known format and 40 words at most, and no merged principle gets a line', () => {
  const merged = new Set([...bank.principles.values()].filter(p => p.status === 'merged').flatMap(p => [p.id, p.alias].filter(Boolean)))
  const known = [/^- [A-Z]{1,2}\d+ \(grade [A-D], (ADOPT|ADAPT)\): .+/, /^- Gap 9: .+/, /^- [A-Z]{1,2}\d+ \(grade [A-D]\): .+ Measure: .+/, /^- [A-Z]{1,2}\d+ \(grade [A-D]\): .+ Why not: .+/, /^- [A-Z]{2}\d+ \((build|commentary|character)(, (commentary|character))*; .+\): .+/]
  for (const l of rulesText.split('\n').filter(x => x.startsWith('- '))) {
    assert.ok(known.some(re => re.test(l)), `unknown format: ${l}`)
    const m = l.match(/^- ([A-Z]{1,2}\d+) /)
    if (m) assert.ok(!merged.has(m[1]), `${m[1]} is merged`)
    assert.ok(l.split(/\s+/).length <= 40, `over 40 words: ${l}`)
  }
})

test('the sections come in order, Shorts holds lines, and R130 resolves to the R81 line', () => {
  const heads = [...rulesText.matchAll(/^## (.+)$/gm)].map(m => m[1])
  assert.deepEqual(heads, [...STAGES, 'Testing', 'Rejected', 'Our data'])
  assert.ok(section('Shorts').filter(l => l.startsWith('- ')).length >= 7)
  assert.match(section('Script').join('\n'), /^- Gap 9: /m)
  assert.ok(!/^- R130 /m.test(rulesText))
  assert.equal(resolveId(bank, 'R130'), resolveId(bank, 'R81'))
  assert.match(rulesText, /^- R81 \(/m)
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
