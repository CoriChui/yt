// The house set: the channel's regular sounds, each with a kind. Temp folders only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { HOUSE_VERSION, isSubscription, moveHouse, normKind, readHouse, readHouseSet, starHouse, writeHouseSet } from '../lib/sfx-library.mjs';
import { sfxSettings } from '../lib/sfx.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfx-house-test-'));

test('an old flat house file reads as sounds with no kind and keeps every one', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'house.json'), '["a","b"]');
  assert.deepEqual(readHouseSet(dir), { version: HOUSE_VERSION, sounds: [{ id: 'a', kind: null }, { id: 'b', kind: null }] });
  starHouse(dir, { id: 'c', kind: 'tap', on: true });
  assert.deepEqual(readHouse(dir), ['a', 'b', 'c']);
});

test('a missing house file is empty', () => {
  assert.deepEqual(readHouseSet(tmp()), { version: 2, sounds: [] });
});

test('normKind makes safe names', () => {
  assert.equal(normKind('UI Click'), 'ui-click');
  assert.equal(normKind('../x'), 'x');
  assert.equal(normKind('Удар'), 'удар');
  assert.equal(normKind('  '), null);
  assert.equal(normKind('a'.repeat(40)).length, 24);
});

test('normKind keeps combining marks, is idempotent, and cuts by letters not code units', () => {
  assert.equal(normKind('\u0939\u093f\u0928\u094d\u0926\u0940'), '\u0939\u093f\u0928\u094d\u0926\u0940');
  const x = `${'a'.repeat(23)}\u{1d400}${'b'.repeat(6)}`;
  assert.equal(normKind(normKind(x)), normKind(x));
  assert.equal(Array.from(normKind(x)).length, 24);
  const ist = normKind('\u0130stanbul');
  assert.ok(!ist.includes('-') && ist.endsWith('stanbul'), ist);
  assert.equal(normKind('e\u0301'), '\u00e9', 'composed form');
});

test('one sound under two kinds, and unstarring one kind leaves the other', () => {
  const dir = tmp();
  starHouse(dir, { id: 'a', kind: 'tap', on: true });
  starHouse(dir, { id: 'a', kind: 'click', on: true });
  starHouse(dir, { id: 'a', kind: 'click', on: true });
  assert.equal(readHouseSet(dir).sounds.length, 2);
  const set = starHouse(dir, { id: 'a', kind: 'tap', on: false });
  assert.deepEqual(set.sounds, [{ id: 'a', kind: 'click' }]);
  assert.deepEqual(readHouseSet(dir).sounds, [{ id: 'a', kind: 'click' }]);
});

test('unstarring with no kind removes every pair of that id', () => {
  const dir = tmp();
  starHouse(dir, { id: 'a', kind: 'tap', on: true });
  starHouse(dir, { id: 'b', kind: 'tap', on: true });
  starHouse(dir, { id: 'a', kind: 'click', on: true });
  assert.deepEqual(starHouse(dir, { id: 'a', on: false }).sounds, [{ id: 'b', kind: 'tap' }]);
});

test('a new star goes at the end of its kind', () => {
  const dir = tmp();
  writeHouseSet(dir, { version: 2, sounds: [{ id: 'x', kind: 'tap' }, { id: 'z', kind: 'click' }] });
  const set = starHouse(dir, { id: 'y', kind: 'tap', on: true });
  assert.deepEqual(set.sounds.map((s) => s.id), ['x', 'y', 'z']);
});

test('moveHouse swaps within a kind only', () => {
  const dir = tmp();
  writeHouseSet(dir, { version: 2, sounds: [{ id: 'x', kind: 'tap' }, { id: 'z', kind: 'click' }, { id: 'y', kind: 'tap' }] });
  const set = moveHouse(dir, { id: 'y', kind: 'tap', by: -1 });
  assert.deepEqual(set.sounds.filter((s) => s.kind === 'tap').map((s) => s.id), ['y', 'x']);
  assert.deepEqual(set.sounds.filter((s) => s.kind === 'click'), [{ id: 'z', kind: 'click' }]);
  const same = moveHouse(dir, { id: 'y', kind: 'tap', by: -1 });
  assert.deepEqual(same.sounds, set.sounds);
  assert.deepEqual(moveHouse(dir, { id: 'x', kind: 'tap', by: 1 }).sounds, set.sounds);
});

test('a bad house file is named', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'house.json'), '{"foo":1}');
  assert.throws(() => readHouseSet(dir), /house\.json/);
});

test('isSubscription reads the licence text', () => {
  assert.equal(isSubscription({ licence: 'Epidemic Sound subscription' }), true);
  assert.equal(isSubscription({ licence: 'CC0 1.0' }), false);
  assert.equal(isSubscription({}), false);
});

test('house settings merge key by key', () => {
  const def = { perKind: 16, kinds: ['tap', 'click', 'swish', 'whoosh', 'reveal', 'fail', 'impact', 'pop'] };
  assert.deepEqual(sfxSettings({}).house, def);
  assert.deepEqual(sfxSettings({ audio: { sfx: { house: { perKind: 4 } } } }).house, { ...def, perKind: 4 });
});
