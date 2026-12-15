import assert from 'node:assert/strict';
import test from 'node:test';
import { BATCH, batchPrompt, beatHash, findings, keyWords, parseReply, planWordFrames } from '../lib/wordframes.mjs';

test('keyWords: things and actions, not function words, in line order, capped', () => {
  const w = keyWords('So then Claude builds a barracks and ships 12 tanks the bridge', 5).map((x) => x.word);
  assert.equal(w.length, 5);
  assert.ok(w.includes('barracks') && w.includes('12'));
  assert.ok(!w.includes('then') && !w.includes('across'));
  assert.deepEqual(keyWords('It is a go.'), []);
});

test('keyWords: a number and a mid-sentence name count even when short', () => {
  const w = keyWords('Then Bob lost 12 of them', 5).map((x) => x.word);
  assert.ok(w.includes('12') && w.includes('Bob'));
});

const placed = { byBeat: [{ toTimeline: (s) => 10 + s }], heard: [[{ word: 'tanks', start: 1, end: 1.5 }]] };
const raw = { beats: [{ label: 'a', voice: 'Look at those tanks' }, { label: 'b' }] };
const times = () => [{ word: 'tanks', start: 1, end: 1.5 }];

test('planWordFrames: preview second = beat preview start + offset in the beat', () => {
  const plan = planWordFrames({ raw, placed, previewBeats: [{ tlStart: 10, len: 5, pStart: 100, pLen: 5 }], scriptWordTimes: times });
  assert.equal(plan.length, 1);
  assert.deepEqual(plan[0].words, [{ word: 'tanks', tl: 11, rel: 1, preview: 101 }]);
});

test('beatHash changes with the line, the times inside the beat and the frames, not with where the beat sits', () => {
  const b = { line: 'x', words: [{ word: 'a', tl: 1, rel: 1 }] };
  assert.equal(beatHash(b, ['f']), beatHash({ ...b }, ['f']));
  assert.notEqual(beatHash(b, ['f']), beatHash(b, ['g']));
  assert.notEqual(beatHash(b, ['f']), beatHash({ ...b, line: 'y' }, ['f']));
  assert.notEqual(beatHash(b, ['f']), beatHash({ ...b, words: [{ word: 'a', tl: 2, rel: 2 }] }, ['f']));
  assert.equal(beatHash(b, ['f']), beatHash({ ...b, words: [{ word: 'a', tl: 51, rel: 1 }] }, ['f']), 'a beat that only moved keeps its key');
});

test('findings: draft warns, final errors, partly is a note, shows is silent', () => {
  const beats = [{ n: 3, label: 'x', words: [{ word: 'tanks', tl: 1 }, { word: 'bridge', tl: 2 }, { word: 'sun', tl: 3 }] }];
  const v = [{ beat: 3, word: 'tanks', verdict: 'does not show', why: 'a menu' }, { beat: 3, word: 'bridge', verdict: 'partly', why: '' }, { beat: 3, word: 'sun', verdict: 'shows', why: '' }];
  assert.deepEqual(findings(beats, v).map((f) => f.severity), ['warning', 'note']);
  assert.deepEqual(findings(beats, v, { final: true }).map((f) => f.severity), ['error', 'note']);
});

test('parseReply drops bad entries; batchPrompt numbers sheets and tiles', () => {
  assert.equal(parseReply({ words: [{ beat: 1, word: 'a', verdict: 'shows' }, { beat: 1, word: 'b', verdict: 'maybe' }, {}] }).length, 1);
  const p = batchPrompt([{ n: 2, line: 'L', words: [{ word: 'a', tl: 1 }, { word: 'b', tl: 2 }] }, { n: 5, line: 'M', words: [{ word: 'c', tl: 3 }] }]);
  assert.match(p, /a \(at 1.00 s\): image 1, tile 1/);
  assert.match(p, /c \(at 3.00 s\): image 2, tile 1/);
  assert.ok(BATCH >= 4);
});

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { frameHash, makeSheet } from '../wordframes.mjs';

test('makeSheet: a 1280x720 jpg of the frames at the given seconds', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-'));
  try {
    const mp4 = path.join(dir, 'a.mp4');
    const g = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=1920x1080:rate=10:duration=4', '-pix_fmt', 'yuv420p', mp4]);
    assert.equal(g.status, 0);
    const out = path.join(dir, 's.jpg');
    makeSheet(mp4, [0.5, 1.5, 2.5], out, path.join(dir, 't'));
    const p = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', out], { encoding: 'utf8' });
    assert.equal(p.stdout.trim(), '1280,720');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('frameHash: the same picture hashes the same in another file and another position, a changed picture does not', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-'));
  try {
    const gen = (name, src) => { const f = path.join(dir, name); assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', src, '-pix_fmt', 'yuv420p', f]).status, 0); return f; };
    const a = gen('a.mp4', 'color=c=red:size=320x180:rate=10:duration=4');
    const b = gen('b.mp4', 'color=c=red:size=320x180:rate=10:duration=2');
    const c = gen('c.mp4', 'color=c=blue:size=320x180:rate=10:duration=2');
    assert.equal(frameHash(a, 3), frameHash(b, 1));
    assert.notEqual(frameHash(a, 1), frameHash(c, 1));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
