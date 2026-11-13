// yt audio music spots: the places music fits by default (the intro, the breaks, the end), in beats and timeline time.
// Fixtures are cut lists made here; nothing reads the real music library.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { musicSpots } from '../lib/music-library.mjs';

const AUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs');

// a read cut: beats with their lengths (seconds) and scenes, at 30 fps
const cutOf = (lens, scenes = lens.map(() => 'S01')) => ({ fps: 30, beats: lens.map((durSec, i) => ({ durSec, scene: scenes[i], kind: 'placeholder' })) });

// beat 1 3 s, beats 2 to 4 voiced, beats 5 and 6 silent for 6 s in all, beats 7 to 9 voiced, beat 10 4 s
const LENS = [3, 4, 4, 4, 3, 3, 4, 4, 4, 4];
const VOICED = [2, 3, 4, 7, 8, 9];

test('musicSpots: the intro before the first voice, a break of 4 s or more, and the end after the last voice', () => {
  const spots = musicSpots(cutOf(LENS), { speech: null, voicedBeats: VOICED, breakSec: 4 });
  assert.deepEqual(spots.map(({ kind, from, to }) => ({ kind, from, to })), [
    { kind: 'intro', from: 1, to: 1 },
    { kind: 'break', from: 5, to: 6 },
    { kind: 'end', from: 10, to: 10 },
  ]);
  assert.equal(spots[0].startSec, 0);
  assert.equal(spots[0].durSec, 3);
  assert.equal(spots[1].startSec, 15);
  assert.equal(spots[1].durSec, 6);
  assert.equal(spots[2].startSec, 33);
  assert.equal(spots[2].durSec, 4);
});

test('musicSpots: a 2 s gap between voice lines is not a break', () => {
  const lens = [3, 4, 4, 4, 1, 1, 4, 4, 4, 4];
  const spots = musicSpots(cutOf(lens), { speech: null, voicedBeats: VOICED, breakSec: 4 });
  assert.deepEqual(spots.map((s) => s.kind), ['intro', 'end']);
});

test('musicSpots: a short silent stretch at a scene change is a break', () => {
  const lens = [3, 4, 4, 4, 1, 1, 4, 4, 4, 4];
  const scenes = ['S01', 'S01', 'S01', 'S01', 'S02', 'S02', 'S02', 'S02', 'S02', 'S02'];
  const spots = musicSpots(cutOf(lens, scenes), { speech: null, voicedBeats: VOICED, breakSec: 4 });
  assert.deepEqual(spots.map(({ kind, from, to }) => ({ kind, from, to })), [
    { kind: 'intro', from: 1, to: 1 },
    { kind: 'break', from: 5, to: 6 },
    { kind: 'end', from: 10, to: 10 },
  ]);
});

test('musicSpots: a silent stretch under 1 s at a scene change is not a break', () => {
  const lens = [3, 4, 4, 4, 0.5, 4, 4, 4, 4];
  const scenes = ['S01', 'S01', 'S01', 'S01', 'S02', 'S02', 'S02', 'S02', 'S02'];
  const spots = musicSpots(cutOf(lens, scenes), { speech: null, voicedBeats: [2, 3, 4, 6, 7, 8], breakSec: 4 });
  assert.deepEqual(spots.map((s) => s.kind), ['intro', 'end']);
  // exactly 1 s is enough
  const one = musicSpots(cutOf([3, 4, 4, 4, 1, 4, 4, 4, 4], scenes), { speech: null, voicedBeats: [2, 3, 4, 6, 7, 8], breakSec: 4 });
  assert.deepEqual(one.map(({ kind, from, to }) => ({ kind, from, to })), [{ kind: 'intro', from: 1, to: 1 }, { kind: 'break', from: 5, to: 5 }, { kind: 'end', from: 9, to: 9 }]);
});

test('musicSpots: once the voice is timed, the speech decides which beats are silent', () => {
  // the words of beats 2 to 4 and 7 to 9, a little inside each beat; beats 5 and 6 have none
  const speech = [{ start: 3.5, end: 14.5 }, { start: 21.4, end: 32.6 }];
  // voicedBeats says beat 5 has a line, but the timed voice has no word there
  const spots = musicSpots(cutOf(LENS), { speech, voicedBeats: [...VOICED, 5], breakSec: 4 });
  assert.deepEqual(spots.map(({ kind, from, to }) => ({ kind, from, to })), [
    { kind: 'intro', from: 1, to: 1 },
    { kind: 'break', from: 5, to: 6 },
    { kind: 'end', from: 10, to: 10 },
  ]);
});

test('musicSpots: no intro when the voice starts on beat 1, no end when it runs to the last beat', () => {
  const spots = musicSpots(cutOf([3, 3, 3]), { speech: null, voicedBeats: [1, 2, 3], breakSec: 4 });
  assert.deepEqual(spots, []);
});

test('musicSpots: a cut with no voice is one spot over every beat', () => {
  const spots = musicSpots(cutOf([3, 3]), { speech: null, voicedBeats: [], breakSec: 4 });
  assert.deepEqual(spots.map(({ kind, from, to, durSec }) => ({ kind, from, to, durSec })), [{ kind: 'intro', from: 1, to: 2, durSec: 6 }]);
});

test('yt audio music spots prints the spots by timeline time, and --json as data', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-spots-')));
  const root = path.join(dir, 'video');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: path.join(dir, 'out') } }));
  const beat = (sec, voice) => ({ scene: 'S01', label: 'b', placeholder: sec, ...(voice ? { voice } : {}) });
  const beats = LENS.map((sec, i) => beat(sec, VOICED.includes(i + 1) ? `Line ${i + 1}.` : null));
  fs.writeFileSync(path.join(root, 'cut.json'), JSON.stringify({ name: 'v', fps: 30, media: {}, beats }));
  const run = (...args) => spawnSync(process.execPath, [AUDIO, 'music', 'spots', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } });
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /intro\s+beat 1\s+0:00\.0 to 0:03\.0\s+3\.0 s/);
  assert.match(r.stdout, /break\s+beats 5 to 6\s+0:15\.0 to 0:21\.0\s+6\.0 s/);
  assert.match(r.stdout, /end\s+beat 10\s+0:33\.0 to 0:37\.0\s+4\.0 s/);
  const j = run('--json');
  assert.equal(j.status, 0, j.stderr);
  const data = JSON.parse(j.stdout);
  assert.deepEqual(data.spots.map((s) => s.kind), ['intro', 'break', 'end']);
  assert.equal(data.voice, 'voice lines');
});
