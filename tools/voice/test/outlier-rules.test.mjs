import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

import { RULES } from '../lib/live.mjs'
import { RUBRICS } from '../lib/auto.mjs'

test('writer rules carry the six outlier patterns with an example each', () => {
  assert.match(RULES, /premise in one breath plus your own reaction/)
  assert.match(RULES, /blew my mind/)
  assert.match(RULES, /Explain only what the picture can't show/)
  assert.match(RULES, /The game pauses five times a second/)
  assert.match(RULES, /numbered list with the stakes/)
  assert.match(RULES, /No resets, no excuses/)
  assert.match(RULES, /To keep things honest, ChatGPT had its own referee/)
  assert.match(RULES, /Stay quiet during the action/)
  assert.match(RULES, /Never read out a list of settings or specs/)
})

test('spoken judge scores up outlier-pattern lines and down visible-description and spec lists', () => {
  assert.match(RUBRICS.spoken, /Score up lines that follow the outlier patterns/)
  assert.match(RUBRICS.spoken, /numbered list with stakes/)
  assert.match(RUBRICS.spoken, /Score down lines that describe what is visible/)
  assert.match(RUBRICS.spoken, /list of settings or specs/)
})

test('channel voice file records the source and says it is a lead', () => {
  const t = readFileSync(new URL('../../../channels/agent-devlog/voice.md', import.meta.url), 'utf8')
  assert.match(t, /## Patterns from the top outliers/)
  assert.match(t, /4 outlier videos/)
  assert.match(t, /2026-12-15/)
  assert.match(t, /a lead and not proof/)
  assert.doesNotMatch(t.split('## Patterns from the top outliers')[1].split('\n## ')[0], /—/)
})
