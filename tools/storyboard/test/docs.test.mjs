import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'

test('the storyboard how-to names every command and reads like a person wrote it', () => {
  const doc = readFileSync(join(FOUNDATION_ROOT, 'docs', 'how-to', 'judge-a-storyboard.md'), 'utf8')
  for (const c of ['yt cut paper', 'yt storyboard', 'yt storyboard approve --words', 'yt storyboard approve --clear', 'yt storyboard status', 'yt build --final', '/yt:paper-edit']) assert.ok(doc.includes(c), c)
  assert.deepEqual(findEmDashes(doc), [])
  assert.deepEqual(findBannedWord(doc), [])
})

test('the how-to explains the timeline: its lanes, its keys and its one setting', () => {
  const doc = readFileSync(join(FOUNDATION_ROOT, 'docs', 'how-to', 'judge-a-storyboard.md'), 'utf8')
  assert.ok(doc.includes('Read the timeline'))
  assert.ok(doc.includes('storyboard.timeline.minBlockPx'))
  for (const lane of ['Scenes', 'Beats', 'Voice', 'Picture share', 'Decisions']) assert.ok(doc.includes(lane), lane)
  assert.match(doc, /estimated/)
  assert.match(doc, /measured/)
  assert.match(doc, /space/i)
})

test('the how-to explains the decisions lane, the approval line and the fallbacks', () => {
  const doc = readFileSync(join(FOUNDATION_ROOT, 'docs', 'how-to', 'judge-a-storyboard.md'), 'utf8')
  assert.match(doc, /scratchpad\.md/)
  assert.match(doc, /on no beat and in no cut/)
  assert.match(doc, /as of when the page was made/)
  assert.match(doc, /stand-in/)
  assert.match(doc, /verify/i)
  assert.match(doc, /approvals\.jsonl/)
})

test('the how-to and the paper-edit command name yt storyboard --draft and the draft states', () => {
  const doc = readFileSync(join(FOUNDATION_ROOT, 'docs', 'how-to', 'judge-a-storyboard.md'), 'utf8')
  assert.ok(doc.includes('yt storyboard --draft'))
  assert.match(doc, /out of date/)
  assert.match(doc, /draft voice/)
  const cmd = readFileSync(join(FOUNDATION_ROOT, 'skills', 'paper-edit', 'SKILL.md'), 'utf8')
  assert.ok(cmd.includes('yt storyboard --draft'))
  assert.deepEqual(findEmDashes(doc + cmd), [])
  assert.deepEqual(findBannedWord(doc + cmd), [])
})

test('the early-render routine is in the how-to, the motion how-to and the paper-edit command', () => {
  const read = (...p) => readFileSync(join(FOUNDATION_ROOT, ...p), 'utf8')
  const docs = read('docs', 'how-to', 'judge-a-storyboard.md') + read('docs', 'how-to', 'render-motion-graphics.md')
  const cmd = read('skills', 'paper-edit', 'SKILL.md')
  for (const t of [docs, cmd]) {
    assert.ok(t.includes('yt motion render <motion.json> --only <name>'))
    assert.ok(t.includes('standin'))
  }
  assert.match(docs, /standin-in-final/)
  assert.match(docs, /replaced, not kept/)
  assert.deepEqual(findEmDashes(docs + cmd), [])
  assert.deepEqual(findBannedWord(docs + cmd), [])
})

test('the how-to explains the guide voice for the draft', () => {
  const doc = readFileSync(join(FOUNDATION_ROOT, 'docs', 'how-to', 'judge-a-storyboard.md'), 'utf8')
  assert.ok(doc.includes('preview.voice.engine'))
  assert.ok(doc.includes('guideVoice'))
  assert.match(doc, /guide Python is missing/)
})
