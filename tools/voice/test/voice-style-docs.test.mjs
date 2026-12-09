// The voice style skill, the script writer and the owner gate say what the feature promises.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'

const read = (p) => fs.readFileSync(path.join(FOUNDATION_ROOT, p), 'utf8')

test('yt:voice-style asks only the owner\'s questions and runs the rest as real tools', () => {
  const t = read('skills/voice-style/SKILL.md')
  assert.match(t, /^name: voice-style$/m)
  assert.match(t, /How many YouTube videos to analyse, 10 to 30/)
  assert.match(t, /What category/)
  assert.match(t, /The speed question[\s\S]*confirm or change it/)
  assert.match(t, /Only what you really need to know/)
  for (const cmd of ['yt voice style new', 'yt voice measure pace', 'yt voice measure lexicon', 'yt voice measure phrases', 'yt voice style check', 'yt study', 'yt outliers search', '--skip-download --write-auto-subs'])
    assert.ok(t.includes(cmd), cmd)
  assert.match(t, /python3 -I/)
  assert.match(t, /Never pick it for them/)
  for (const w of ['scout', 'reader', 'bank miner', 'style writer']) assert.match(t, new RegExp(`\\*\\*The ${w}\\*\\*`), w)
})

test('the script writer and /yt:script read the picked style, and stop without one', () => {
  const w = read('agents/script-writer.md')
  assert.match(w, /yt voice style show/)
  assert.match(w, /pick a voice style first, stop and report/)
  assert.match(w, /no entries yet[\s\S]*take the nearest one/)
  assert.doesNotMatch(w, /yt channel path voice/)
  const s = read('skills/script/SKILL.md')
  assert.match(s, /yt voice style show` must name a style/)
  assert.match(s, /Never pick for them/)
})

test('the voice style is an owner gate in AGENTS.md, and the new docs read like a person wrote them', () => {
  assert.match(read('AGENTS.md'), /Owner gates, in order: [^\n]*the story brief, the voice style \(picked from `yt voice style list` before the voice draft\), the storyboard,/)
  for (const p of ['docs/how-to/pick-a-voice-style.md', 'docs/how-to/make-a-voice-style.md', 'docs/explanation/voice-styles.md', 'skills/voice-style/SKILL.md']) {
    const t = read(p)
    assert.deepEqual(findEmDashes(t), [], p)
    assert.deepEqual(findBannedWord(t), [], p)
  }
})
