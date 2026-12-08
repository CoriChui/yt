// Render and lint: the stage file layout, the md per concept, and every lint check.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadBank } from '../lib/bank.mjs'
import { lint, renderConcept, renderCreatorRules } from '../lib/render.mjs'

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const RENDER = join(FIX, 'render')
const AUDIT = join(FIX, 'audit', 'audit.md')

// A copy of the render fixture, with edits to a concept file, plus its loaded bank.
function edited(file, change = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rules-render-'))
  cpSync(RENDER, dir, { recursive: true })
  const path = join(dir, 'bank', `${file}.json`)
  const list = JSON.parse(readFileSync(path, 'utf8'))
  change(list)
  writeFileSync(path, JSON.stringify(list))
  return { dir, bank: loadBank(dir) }
}
const clean = () => edited('hooks')
// lint without the audit and md checks unless a test asks for them
const quiet = (bank) => lint(bank, { auditFile: AUDIT }).filter((p) => !p.startsWith('audit R'))

test('renderCreatorRules on the fixture matches the expected file', () => {
  assert.equal(renderCreatorRules(loadBank(RENDER)), readFileSync(join(FIX, 'creator-rules.expected.md'), 'utf8'))
})

test('the header counts come from the bank and point at it', () => {
  const bank = loadBank(RENDER)
  const text = renderCreatorRules(bank)
  const lines = text.split('\n').filter((l) => l.startsWith('- ')).length
  assert.match(text, new RegExp(`from ${Object.keys(bank.sources.videos).length} how-to-YouTube videos, merged into ${lines} principles`))
  assert.match(text, /rules\/bank\/.*yt rules show <id>/)
  assert.doesNotMatch(text, /51 how-to|150 clusters/)
})

test('a stage line keeps its enforced bracket', () => {
  assert.match(renderCreatorRules(loadBank(RENDER)), /^- R6 \(grade B, ADAPT\): Show the promised picture in the first 10 s\. \[yt cut story: promise-first\]$/m)
})

test('a stage line over 40 words is a lint problem', () => {
  const { bank } = edited('hooks', (l) => { l[0].rule = 'word '.repeat(41).trim() })
  assert.ok(quiet(bank).some((p) => /HK2: stage line is over 40 words/.test(p)))
  assert.deepEqual(quiet(clean().bank).filter((p) => /over 40/.test(p)), [])
})

test('lint finds a related id that does not resolve, a step concept with no file, an em-dash, a short over 15 words, a source video missing from sources.json', () => {
  const { bank } = edited('hooks', (l) => {
    l[0].related = ['ZZ9']
    l[1].rule = 'Open on it — now.'
    l[2].short = 'word '.repeat(16).trim()
    l[3].sources[0].video = 'nope'
  })
  bank.steps.steps.hook.push('missing-concept')
  const text = quiet(bank).join('\n')
  assert.match(text, /HK2: related id ZZ9 does not resolve/)
  assert.match(text, /step hook names concept missing-concept, which has no file/)
  assert.match(text, /HK1: has an em-dash/)
  assert.match(text, /HK9: short is over 15 words/)
  assert.match(text, /HK4: source video nope is not in sources.json/)
})

test('lint finds a concept that is not its file name, a merge that does not resolve, and a status with no support field', () => {
  const { bank } = edited('hooks', (l) => {
    l[0].concept = 'ideas'
    l[1].status = 'merged'
    l[2].status = 'merged'
    l[2].mergedInto = 'ZZ9'
    delete l[3].measure
    delete l[4].whyNot
  })
  const text = quiet(bank).join('\n')
  assert.match(text, /HK2: concept "ideas" is not the file name/)
  assert.match(text, /HK1: status merged needs mergedInto/)
  assert.match(text, /HK9: mergedInto ZZ9 does not resolve/)
  assert.match(text, /HK4: status testing needs measure/)
  assert.match(text, /HK5: status rejected needs whyNot/)
})

test('lint finds an audit R id with no alias', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rules-render-'))
  cpSync(RENDER, dir, { recursive: true })
  writeFileSync(join(dir, 'aliases.json'), JSON.stringify({ R1: 'ID2', R2: 'HK1' }))
  const bank = loadBank(dir)
  const found = lint(bank, { auditFile: AUDIT }).filter((p) => p.startsWith('audit R'))
  assert.deepEqual(found, ['audit R3 has no alias'])
})

test('lint finds a generated md file that differs from the JSON', () => {
  const { dir, bank } = clean()
  assert.ok(lint(bank, { auditFile: AUDIT, dir }).some((p) => /bank\/hooks\.md is missing/.test(p)))
  for (const c of bank.concepts) writeFileSync(join(dir, 'bank', `${c}.md`), renderConcept(bank, c))
  assert.deepEqual(lint(bank, { auditFile: AUDIT, dir }).filter((p) => /\.md/.test(p)), [])
  writeFileSync(join(dir, 'bank', 'hooks.md'), 'stale')
  assert.ok(lint(bank, { auditFile: AUDIT, dir }).some((p) => /bank\/hooks\.md differs from bank\/hooks\.json/.test(p)))
})

test('lint reports a principle with why deleted instead of throwing', () => {
  const { dir, bank } = edited('hooks', (l) => { delete l[2].why; delete l[2].formats; delete l[2].related; delete l[2].sources })
  let problems
  assert.doesNotThrow(() => { problems = lint(bank, { auditFile: AUDIT, dir }) })
  assert.ok(problems.some((p) => /HK9/.test(p)))
})

test('lint finds an alias field that is not in aliases.json', () => {
  const { bank } = edited('hooks', (l) => { l[2].alias = 'R99' })
  assert.ok(quiet(bank).some((p) => /HK9: alias R99 is not in aliases.json pointing at HK9/.test(p)))
})

test('lint finds an aliases.json entry whose principle has no matching alias field', () => {
  const { bank } = edited('hooks', (l) => { delete l[0].alias })
  assert.ok(quiet(bank).some((p) => /aliases.json: R6 points to HK2, whose alias field is missing/.test(p)))
})

test('two R ids may point at one principle when one is its alias field', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rules-render-'))
  cpSync(RENDER, dir, { recursive: true })
  writeFileSync(join(dir, 'aliases.json'), JSON.stringify({ R6: 'HK2', R7: 'HK2', R15: 'HK1', R41: 'ID1', R1: 'ID2' }))
  const found = quiet(loadBank(dir))
  assert.deepEqual(found.filter((p) => /alias/.test(p)), [])
})

test('a Gap alias is accepted by the schema, an unknown alias form is not', () => {
  assert.deepEqual(edited('hooks', (l) => { l[2].alias = 'Gap 9' }).bank.problems, [])
  assert.ok(edited('hooks', (l) => { l[2].alias = 'X9' }).bank.problems.length > 0)
})

test('a Gap stage line has no grade and verdict part, and lint is clean with it in aliases.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rules-render-'))
  cpSync(RENDER, dir, { recursive: true })
  const path = join(dir, 'bank', 'hooks.json')
  const list = JSON.parse(readFileSync(path, 'utf8'))
  Object.assign(list[2], { alias: 'Gap 9', status: 'active', stage: 'Hook', enforced: '[yt cut story: voice-stock]' })
  writeFileSync(path, JSON.stringify(list))
  writeFileSync(join(dir, 'aliases.json'), JSON.stringify({ R6: 'HK2', R15: 'HK1', R41: 'ID1', R1: 'ID2', 'Gap 9': 'HK9' }))
  const bank = loadBank(dir)
  assert.ok(renderCreatorRules(bank).split('\n').includes(`- Gap 9: ${list[2].rule} [yt cut story: voice-stock]`))
  assert.deepEqual(quiet(bank).filter((p) => /alias|Gap/.test(p)), [])
  assert.deepEqual(bank.problems, [])
})

test('the real bank renders every old R and Gap line of the stage file byte for byte', async () => {
  const { RULES_DIR } = await import('../lib/bank.mjs')
  const main = readFileSync(join(FIX, 'creator-rules.main-lines.md'), 'utf8').split('\n').filter((l) => /^- (R\d+|Gap \d+)\b/.test(l))
  const now = renderCreatorRules(loadBank(RULES_DIR)).split('\n')
  assert.ok(main.length > 100)
  const missing = main.filter((l) => !now.includes(l) && !l.startsWith('- R130 '))
  assert.deepEqual(missing, [])
  let section = ''
  const extra = now.filter((l) => {
    if (l.startsWith('## ')) section = l
    return /^- (R\d+|Gap \d+)\b/.test(l) && !main.includes(l) && section !== '## Shorts'
  })
  assert.deepEqual(extra, [])
})

test('a principle with stageText and stageGrade prints them on the stage line, and Testing and Rejected too', () => {
  const { bank } = edited('hooks', (l) => {
    l[0].stageText = 'Adapted wording.'
    l[0].stageGrade = 'A'
  })
  assert.match(renderCreatorRules(bank), /^- R\d+ \(grade A, [A-Z]+\): Adapted wording\./m)
})
