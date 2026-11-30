import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { momentsNote } from '../lib/stale.mjs';

test('yt build says when the last recording has no moments yet, and is quiet when they are current', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-moments-stale-'));
  const state = path.join(root, 'state');
  fs.mkdirSync(state);
  assert.equal(momentsNote(root, state), null, 'never recorded');
  fs.writeFileSync(path.join(state, 'rec.log'), '2026-11-09T10:00:00.000Z rec: recording started\n');
  assert.equal(momentsNote(root, state), null, 'no recording has stopped');
  fs.appendFileSync(path.join(state, 'rec.log'), '2026-11-09T11:00:00.000Z rec: recording stopped, /m/a.mp4\n2026-11-09T11:00:01.000Z check: ok\n');
  assert.match(momentsNote(root, state), /no moments\/moments\.json; run \/yt:moments/);
  fs.mkdirSync(path.join(root, 'moments'));
  const f = path.join(root, 'moments', 'moments.json');
  fs.writeFileSync(f, '{}');
  assert.equal(momentsNote(root, state), null);
  const before = new Date('2026-11-09T10:30:00Z');
  fs.utimesSync(f, before, before);
  assert.match(momentsNote(root, state), /older than the last recording/);
});
