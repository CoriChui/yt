// Every doc named in rules/steps.json carries its step's checklist line, and the agent docs point at the verdict file.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'

const steps = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'rules/steps.json'), 'utf8'))
const read = (p) => readFileSync(join(FOUNDATION_ROOT, p), 'utf8')

test('every step in steps.json has docs, and every doc exists', () => {
  assert.deepEqual(Object.keys(steps.docs).sort(), Object.keys(steps.steps).sort())
  for (const paths of Object.values(steps.docs)) for (const p of paths) assert.ok(read(p).length > 0, p)
})

for (const [step, paths] of Object.entries(steps.docs)) {
  for (const p of paths) {
    test(`${p} has the ${step} checklist step`, () => {
      const text = read(p)
      assert.ok(text.includes(`Run \`yt rules checklist ${step}\` in the video folder.`), `${p} lacks the ${step} step`)
      assert.ok(text.includes(`Write \`rules/${step}.json\``), `${p} lacks the verdict file`)
      assert.ok(text.includes(`End the report with \`yt rules summary ${step}\`: what failed, in three groups.`), `${p} lacks the summary line`)
      assert.ok(text.includes('A failed YouTuber rule gets fixed, or the owner waives it'), `${p} lacks the strict group`)
      assert.ok(text.includes('A failed YouTuber note or our-data rule is a note.'), `${p} lacks the notes group`)
      assert.ok(text.includes('`--batch 2`'), `${p} lacks the batches`)
      assert.deepEqual(findEmDashes(text.slice(text.indexOf('yt rules checklist') - 50, text.indexOf('yt rules checklist') + 600)), [])
    })
  }
}

test('the script skill puts the checklist after the voice style step', () => {
  const text = read('skills/script/SKILL.md')
  const style = text.indexOf('`yt voice style show`')
  const list = text.indexOf('`yt rules checklist script`')
  assert.ok(style >= 0 && list > style)
})

const AGENT_DOCS = {
  'agents/critic.md': 'build',
  'agents/script-writer.md': 'script',
  'agents/scenario-checker.md': 'scenario',
  'agents/sound-designer.md': 'music',
  'agents/analyst.md': 'after-publish',
}
for (const [p, step] of Object.entries(AGENT_DOCS)) {
  test(`${p} says its brief carries the ${step} checklist`, () => {
    const text = read(p)
    assert.match(text, new RegExp(`checklist.*rules/${step}\\.json`))
    assert.match(text, /every line of every batch needs an entry, in all three groups/)
  })
}

test('the sound designer doc names both its verdict files', () => {
  const text = read('agents/sound-designer.md')
  assert.match(text, /rules\/sfx\.json/)
})

test('the how-to exists and is plain', () => {
  const text = read('docs/how-to/check-a-video-against-the-rules.md')
  assert.deepEqual(findEmDashes(text), [])
  assert.deepEqual(findBannedWord(text), [])
  for (const w of ['yt rules checklist', 'yt rules show', 'yt rules check', 'yt rules summary', 'YouTuber rules', 'YouTuber notes', 'Our data', 'waived', '--batch 2', '--all']) assert.ok(text.includes(w), w)
})
