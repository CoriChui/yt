import assert from 'node:assert/strict'
import { test } from 'node:test'

import { FUNNY_SYSTEM, RULES } from '../lib/live.mjs'
import { scriptedIn } from '../../core/lib/speech.mjs'
import { readFileSync } from 'node:fs'

test('writer rules: setup and narrator reactions are asked for, other people\'s feelings stay banned', () => {
  assert.match(RULES, /Setup, suspense and your own reaction/)
  assert.match(RULES, /one line in four/)
  assert.match(RULES, /a surprise only where the result was really unusual/)
  assert.match(RULES, /never says? what other people or the AIs felt|What other people or the AIs felt is still never said/)
})

test('funny pass: the narrator may react, nobody else\'s feelings', () => {
  assert.doesNotMatch(FUNNY_SYSTEM, /never say what anyone felt/)
  assert.match(FUNNY_SYSTEM, /never say what anyone else felt/)
  assert.match(FUNNY_SYSTEM, /I did not see that coming/)
})

test('lint: the suspense and reaction lines are not marked as scripted link words', () => {
  const cfg = JSON.parse(readFileSync(new URL('../../../channels/agent-devlog/config.json', import.meta.url), 'utf8'))
  for (const line of ['And what happened next was not what I expected.', 'Then it got weird.', 'I did not see that coming.']) {
    assert.deepEqual(scriptedIn(line, cfg.speech), [], line)
  }
})

test('rule text: AGENTS.md and the channel voice file allow the narrator\'s reactions with the owner\'s words', () => {
  const root = new URL('../../../', import.meta.url)
  for (const f of ['AGENTS.md', 'channels/agent-devlog/voice.md']) {
    const t = readFileSync(new URL(f, root), 'utf8')
    assert.match(t, /what happened next was not what I expected/, f)
    assert.match(t, /almost all Youtubers use it/, f)
    assert.doesNotMatch(t, /Never write how something felt\./, f)
  }
})
