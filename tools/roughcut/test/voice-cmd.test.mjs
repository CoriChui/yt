import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs');

function folder(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-voice-'));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'Voice try', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: path.join(root, 'out') } }));
  for (const [k, v] of Object.entries(files)) fs.writeFileSync(path.join(root, k), typeof v === 'string' ? v : JSON.stringify(v));
  return root;
}
const run = (root, args) => spawnSync('node', [yt, 'voice', ...args], { cwd: root, encoding: 'utf8' });
const base = { beats: [{ label: 'Hook', voice: 'It counts down.' }, { label: 'End', voice: 'That was it.' }] };

test('yt voice approve writes voice-approved.json from the base cut and the change list', () => {
  const root = folder({ 'voice-base.json': base, 'voice-changes.json': [{ from: 'That was it.', to: 'That was all.', v: 2, words: 'yes, say all' }] });
  const r = run(root, ['approve']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'voice-approved.json'), 'utf8')), { Hook: 'It counts down.', End: 'That was all.' });
  assert.match(r.stdout, /2 lines, 1 change/);
});

test('the base, the changes and the output can be named as arguments; no changes file means the base alone', () => {
  const root = folder({ 'frozen.json': base });
  const r = run(root, ['approve', '--base', 'frozen.json', '--out', 'list.json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'list.json'), 'utf8')), { Hook: 'It counts down.', End: 'That was it.' });
});

test('a missing base, a change without the owner words and a change that matches nothing all fail and write nothing', () => {
  let root = folder({});
  let r = run(root, ['approve']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /base cut/);
  root = folder({ 'voice-base.json': base, 'voice-changes.json': [{ from: 'x', to: 'y', v: 1 }] });
  r = run(root, ['approve']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /voice-changes\.json/);
  assert.ok(!fs.existsSync(path.join(root, 'voice-approved.json')));
  root = folder({ 'voice-base.json': base, 'voice-changes.json': [{ from: 'nothing like it', to: 'y', v: 1, words: 'w' }] });
  r = run(root, ['approve']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /matches no approved line/);
});
