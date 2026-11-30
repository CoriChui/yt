import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ownerWord } from '../lib/word.mjs'

const CASES = {
  hold: ['stop', 'No, that is wrong', 'wait', 'ok wait', 'hold on', 'Looks good. But wait for my call', "don't go on", 'do not continue until I say', 'stop here for now', "don’t start the draft yet", 'not yet', 'just answer me', 'stop, do not go ahead', 'cancel that', 'pause the flow', "leave it"],
  ask: ['why is beat 3 so long?', 'what did you change', 'Is the brief done', 'yes. Why is beat 3 long?', 'why did you go ahead with that?', 'the hook is weaker now?'],
  null: ['go on', 'yes', 'wait for the render, then continue', 'can we now continue with the edit?', 'can you make the sky darker?', 'could you please fix beat 4?', 'no changes, approved', 'looks good, no notes', "don't use red on the cards", 'make the hook shorter', 'why not. keep going', '', 'option 2, please', 'should we try another title?', 'See https://x.y/z?a=1'],
}
for (const [want, texts] of Object.entries(CASES)) {
  for (const text of texts) test(`${want}: ${text}`, () => assert.equal(String(ownerWord(text)), want))
}
test('nothing at all', () => assert.equal(ownerWord(undefined), null))
