// R35 per channel: a channel whose config empties hook.aiHeadline never warns on AI as the headline.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadChannelConfig } from '../../core/lib/project.mjs'
import { packagingWarnings } from '../lib/check.mjs'

const UPLOAD = {
  title: 'I gave an agent a one-page spec for a timer',
  description: 'description.md',
  thumbnail: 'thumbnail.png',
  thumbnailText: 'ONE PAGE',
  chapters: ['0:00 Hook', '0:12 Build', '0:30 End'],
  pinned: 'Which key would you add to the timer?',
  synthetic: { answer: 'no', why: 'Everything shown is real footage of the build.' },
}

test('R35 per channel: ai-commentary empties hook.aiHeadline and never warns on AI as the headline', () => {
  const ch = loadChannelConfig('ai-commentary').config
  assert.deepEqual(ch.hook.aiHeadline, {})
  const upload = { ...UPLOAD, title: 'AI builds Doom', thumbnailText: 'IT RANG' }
  assert.equal(packagingWarnings({ upload, config: ch }).some((w) => /R35/.test(w)), false)
  assert.match(packagingWarnings({ upload, config: loadChannelConfig('agent-devlog').config }).join('\n'), /R35/)
})
