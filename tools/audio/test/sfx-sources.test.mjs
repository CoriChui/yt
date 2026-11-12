// The sound library rule: every sound has a SOURCES line (name, URL, licence, date). The sounds live outside the repo; the
// repo holds the list only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { libraryProblems, parseSources } from '../sfx.mjs';
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs';

const text = `# Sources

## In the library

- tick.wav | https://example.org/tick | CC0 | 2026-11-11
- pop.ogg | https://example.org/pop | CC0 1.0 | 2026-11-11

## To fetch

- whoosh.wav | https://example.org/whoosh | CC0 | -
`;

test('parseSources reads the library section only', () => {
  assert.deepEqual(parseSources(text), [
    { file: 'tick.wav', url: 'https://example.org/tick', licence: 'CC0', date: '2026-11-11' },
    { file: 'pop.ogg', url: 'https://example.org/pop', licence: 'CC0 1.0', date: '2026-11-11' },
  ]);
  assert.deepEqual(parseSources(''), []);
});

test('libraryProblems: a file with no line, a line with no file, a bad date, a non-sound file', () => {
  const lines = parseSources(text);
  assert.deepEqual(libraryProblems(['tick.wav', 'pop.ogg'], lines), []);
  const p = libraryProblems(['tick.wav', 'extra.wav', 'notes.txt'], [...lines, { file: 'x', url: 'u', licence: 'CC0', date: 'yesterday' }]);
  assert.ok(p.some((m) => /extra.wav has no line in SOURCES.md/.test(m)));
  assert.ok(p.some((m) => /pop.ogg is in SOURCES.md but not in the folder/.test(m)));
  assert.ok(p.some((m) => /x: the date must be YYYY-MM-DD/.test(m)));
  assert.ok(!p.some((m) => /notes.txt/.test(m)), 'a text file is not a sound and is ignored');
});

test('the repo holds the licence list and no sound file', () => {
  const dir = path.join(FOUNDATION_ROOT, 'assets', 'sfx');
  assert.ok(!fs.readdirSync(dir).some((f) => /\.(wav|mp3|ogg|flac|aif|aiff|m4a)$/i.test(f)));
  for (const l of parseSources(fs.readFileSync(path.join(dir, 'SOURCES.md'), 'utf8'))) {
    assert.match(l.url, /^https?:\/\//, `${l.file}: URL`);
    assert.ok(l.licence, `${l.file}: licence`);
    assert.match(l.date, /^\d{4}-\d{2}-\d{2}$/, `${l.file}: date`);
  }
});
