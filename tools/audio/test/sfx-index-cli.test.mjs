// yt audio sfx index and find, through the command line, over a temp library named by config audio.sfx.library.
// The recording state is a fake state file in a temp video folder, never the real OBS. Sounds are lavfi sines.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const AUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs');

function setup({ recording = false } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfx-cli-')));
  const out = path.join(dir, 'out');
  const lib = path.join(dir, 'lib');
  fs.mkdirSync(path.join(out, 'state'), { recursive: true });
  if (recording) fs.writeFileSync(path.join(out, 'state', 'recording.json'), '{}');
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out }, audio: { sfx: { library: lib } } }));
  const files = ['kenney/soft-click.wav', 'kenney/loud-click.wav', 'mixkit/mixkit-pop-2358.wav', 'mixkit/door.aif'];
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(lib, 'inbox', f)), { recursive: true });
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2', path.join(lib, 'inbox', f)]);
    assert.equal(r.status, 0, String(r.stderr));
  }
  const rec = (file) => ({ file, source: file.split('/')[0], pack_or_category: 'p', page_url: 'https://x/p', licence: 'CC0 1.0', licence_url: 'https://x/l', licence_proof: null, fetched: '2026-11-12' });
  fs.writeFileSync(path.join(lib, 'inbox', 'manifest.json'), JSON.stringify(files.map(rec)));
  return { dir, lib };
}
const yt = (dir, ...args) => spawnSync('node', [AUDIO, 'sfx', ...args], { cwd: dir, encoding: 'utf8' });

test('index refuses while OBS records, and writes nothing', () => {
  const { dir, lib } = setup({ recording: true });
  const r = yt(dir, 'index');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /OBS is recording; this measures sound with ffmpeg and would make the recording stutter\. Run it after yt rec stop\./);
  assert.equal(fs.existsSync(path.join(lib, 'index.json')), false);
});

test('find without an index says to run index first', () => {
  const { dir } = setup();
  const r = yt(dir, 'find', 'click');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /run yt audio sfx index first/);
});

test('index prints the summary and the files it does not offer; find lists matches and takes --limit', () => {
  const { dir, lib } = setup();
  const r = yt(dir, 'index');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^3 sounds offered \(kenney 2, mixkit 1\)$/m);
  assert.match(r.stdout, /mixkit\/door\.aif \(not a playable format\)/);
  assert.ok(fs.existsSync(path.join(lib, 'index.json')));

  const all = yt(dir, 'find', 'click');
  assert.equal(all.status, 0, all.stderr);
  const lines = all.stdout.trim().split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[2], /^Freesound: https:\/\/freesound\.org\/search\/\?q=click/);
  assert.match(lines[0], /^[0-9a-f]{12}  0\.\d\d s  kenney  CC0 1\.0  kenney\/(soft|loud)-click\.wav$/);

  assert.equal(yt(dir, 'find', 'click', '--limit', '1').stdout.trim().split('\n').length, 2);
  const bad = yt(dir, 'find', 'click', '--limit', 'x');
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /--limit needs a whole number/);
  assert.match(yt(dir, 'find', 'nothingmatches').stdout, /nothing in the library matches/);
});
