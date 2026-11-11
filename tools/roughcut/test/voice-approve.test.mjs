import assert from 'node:assert/strict';
import test from 'node:test';

import { applyChanges, baseLines } from '../lib/voice-approve.mjs';
import { checkApprovedVoice } from '../lib/qa-voice.mjs';
import { validate } from '../../core/lib/validate.mjs';

const base = baseLines([
  { label: 'Hook', voice: 'It counts down.' },
  { label: 'Run', voice: 'We ran it twice.' },
  { label: 'Silent' },
  { label: 'End', voice: 'That was it.' },
]);

test('base lines come from the voiced beats only', () => {
  assert.deepEqual(base, { Hook: 'It counts down.', Run: 'We ran it twice.', End: 'That was it.' });
});

test('replace, substring replace, add, cut and relabel apply in order', () => {
  const { approved, applied } = applyChanges(base, [
    { from: 'It counts down.', to: 'It counts down by one.', v: 2, words: 'yes' },
    { from: 'twice', sub: true, to: 'three times', v: 2, words: 'ok' },
    { add: true, label: 'New', to: 'A new line.', v: 3, why: 'owner asked', words: 'add it' },
    { cut: true, from: 'That was it.', v: 3, why: 'too long', words: 'cut it' },
    { relabel: { from: 'Run', to: 'Run two' }, v: 3, why: 'beat renamed', words: 'fine' },
  ]);
  assert.equal(applied, 5);
  assert.deepEqual(approved, { Hook: 'It counts down by one.', 'Run two': 'We ran it three times.', New: 'A new line.' });
});

test('a change that matches nothing, a bad relabel and a duplicate add all throw', () => {
  assert.throws(() => applyChanges(base, [{ from: 'nope', to: 'x', v: 1, words: 'w' }]), /change 1: matches no approved line/);
  assert.throws(() => applyChanges(base, [{ relabel: { from: 'Gone', to: 'X' }, v: 1, why: 'w', words: 'w' }]), /no approved line for "Gone"/);
  assert.throws(() => applyChanges(base, [{ add: true, label: 'Hook', to: 'x', v: 1, why: 'w', words: 'w' }]), /already has a line/);
});

test('the change list schema wants the owner words on every entry', () => {
  const ok = [{ from: 'a', to: 'b', v: 1, words: 'yes' }, { add: true, label: 'L', to: 't', v: 1, why: 'r', words: 'yes' }];
  assert.deepEqual(validate('voice-changes', ok), []);
  assert.ok(validate('voice-changes', [{ from: 'a', to: 'b', v: 1 }]).length > 0);
  assert.ok(validate('voice-changes', [{ cut: true, from: 'a', v: 1, words: 'x' }]).length > 0, 'a cut needs a reason');
  assert.deepEqual(validate('voice-changes', []), []);
});

test('voice-approved: reverted, unapproved and missing lines are errors', () => {
  const beats = [
    { n: 1, label: 'Hook', voice: 'It counts down.' },
    { n: 2, label: 'Run', voice: 'We ran it once.' },
    { n: 3, label: 'Extra', voice: 'Something new.' },
    { n: 4, label: 'Quiet', voice: '' },
  ];
  const f = checkApprovedVoice(beats, { Hook: 'It counts down.', Run: 'We ran it twice.' });
  assert.deepEqual(f.map((x) => [x.beat, x.rule, x.severity]), [[2, 'voice-approved', 'error'], [3, 'voice-approved', 'error']]);
  assert.match(f[0].evidence, /not the approved one/);
  assert.match(f[1].evidence, /no approved line/);
});
