import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkFocusProps, lateHighlights } from '../lib/qa-focus.mjs';

test('a highlight must be finished by 70% of its beat', () => {
  const late = lateHighlights({ seconds: 1.0, kind: 'fail', kindAt: 0.5 });
  assert.equal(late.length, 1);
  assert.equal(late[0].rule, 'highlight-late');
  assert.match(late[0].evidence, /finishes at 1\.05 s of a 1\.00 s beat/);
  assert.deepEqual(lateHighlights({ seconds: 4.0, kind: 'fail', kindAt: 0.5 }), []);
  assert.deepEqual(lateHighlights({ kind: 'fail', kindAt: 0.5 }), [], 'no beat length, nothing to compare');
});

test('the limit comes from config, not from the code', () => {
  const props = { seconds: 4.0, kind: 'fail', kindAt: 2.5 };
  assert.equal(lateHighlights(props).length, 1);
  assert.deepEqual(lateHighlights(props, { lateAt: 0.9, drawAfterKind: 0.55 }), []);
});

test('footage highlights are the same underline: a speaker tag or an unknown kind is an error', () => {
  assert.deepEqual(checkFocusProps({ kind: 'pass' }), []);
  assert.equal(checkFocusProps({ kind: 'pass', speaker: { name: 'host' } })[0].rule, 'highlight-style');
  assert.equal(checkFocusProps({ kind: 'glow' })[0].rule, 'highlight-style');
  assert.deepEqual(checkFocusProps({ kind: 'number' }), []);
});
