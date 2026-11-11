import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { addNote, archiveNotes, batchText, checkNote, readNotes } from '../lib/review-notes.mjs';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-notes-')), 'review-notes.json');

test('a note is a timeline time plus text, saved and read back numbered', () => {
  const f = tmp();
  assert.deepEqual(readNotes(f), []);
  addNote(f, { at: 12.4, text: 'the title is late', beat: 3 }, { now: new Date('2026-11-11T10:00:00Z') });
  addNote(f, { at: '1:05.5', text: '  too   still here ' });
  const notes = readNotes(f);
  assert.deepEqual(notes.map((n) => [n.n, n.at, n.text, n.beat ?? null]), [[1, 12.4, 'the title is late', 3], [2, 65.5, 'too still here', null]]);
  assert.equal(notes[0].savedAt, '2026-11-11T10:00:00.000Z');
  assert.equal(batchText(notes), '1. 0:12.4 (beat 3) the title is late\n2. 1:05.5 too still here');
});

test('an empty note, a bad time, a time past the end and a huge note are refused with a reason', () => {
  assert.throws(() => checkNote({ at: 3, text: '   ' }), /empty/);
  assert.throws(() => checkNote({ at: 'soon', text: 'x' }), /bad time/);
  assert.throws(() => checkNote({ at: 500, text: 'x' }, { total: 60 }), /after the end/);
  assert.throws(() => checkNote({ at: 3, text: 'x'.repeat(3000) }), /longer than/);
  assert.throws(() => checkNote({ at: -1, text: 'x' }), /bad time/);
});

test('an unreadable file is no notes, and archiving moves the file aside instead of deleting it', () => {
  const f = tmp();
  fs.writeFileSync(f, '{nope');
  assert.deepEqual(readNotes(f), []);
  fs.writeFileSync(f, JSON.stringify({ notes: [{ at: 1, text: 'a' }] }));
  const to = archiveNotes(f, { now: new Date('2026-11-11T10:00:00Z') });
  assert.ok(fs.existsSync(to) && !fs.existsSync(f));
  assert.equal(readNotes(to).length, 1);
  assert.equal(archiveNotes(f), null);
});
