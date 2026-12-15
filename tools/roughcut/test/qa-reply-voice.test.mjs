import test from 'node:test';
import assert from 'node:assert/strict';
import { checkReplyCardVoice, replyCardItems } from '../lib/qa-reply-voice.mjs';

const card = (name, beat) => ({ name, beat, composition: 'MsgCard', props: { rec: { who: 'CLAUDE', clock: '1:41' } } });
const beats = [{ n: 1, src: 'CARD_27' }, { n: 2, src: 'CARD_28' }];
const media = { CARD_27: '/x/card-27.draft.mp4', CARD_28: '/x/card-28.mp4' };

test('a card maps to its beat by render name, not the stale beat number', () => {
  const items = replyCardItems([card('card-27', 36), card('card-28', 37)], beats, media);
  assert.deepEqual(items.map((i) => i.beat), [1, 2]);
});

test('a reply card with no voice is an error', () => {
  const items = replyCardItems([card('card-27', 36)], beats, media);
  const f = checkReplyCardVoice(items, [{}, { voice: 'x' }]);
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, 'reply-card-silent');
  assert.equal(f[0].severity, 'error');
});

test('a voice line, or a silent reason, clears it', () => {
  const items = replyCardItems([card('card-27', 36)], beats, media);
  assert.equal(checkReplyCardVoice(items, [{ voice: 'They hit back.' }, {}]).length, 0);
  assert.equal(checkReplyCardVoice(items, [{ silent: 'the reply text is the joke' }, {}]).length, 0);
  assert.equal(checkReplyCardVoice(items, [{ silent: ' ' }, {}]).length, 1);
});
