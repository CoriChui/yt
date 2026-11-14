// Dynamic music through the places that play it: the cut list's tags reach the envelope, and the preview bed and Resolve's
// clips (keyframes and baked) follow the same curve. Also "in": "continue" and what the music hash sees.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { dbAt, musicEnvelope } from '../../audio/lib/music-duck.mjs';
import { readCut } from '../lib/cut.mjs';
import { musicHash } from '../lib/cut-hash.mjs';
import { beatTags, musicBed, musicClips, placeMusic, readMusic } from '../lib/music.mjs';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const DUCK = { depthDb: -12, leadSec: 0.08, attackSec: 0.15, releaseSec: 0.6, minPauseSec: 1, floorDb: -60 };
const DYN = { enabled: true, dropBeforeSec: 0.5, returnAfterSec: 0.8, explainExtraDb: -4 };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);

const tone = (dir, sec) => {
  const f = path.join(dir, `tone-${sec}.wav`);
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${sec}:sample_rate=48000`, '-ac', '2', '-y', f]).status, 0);
  return f;
};
const rms = (file, from, to) => {
  const o = spawnSync('ffmpeg', ['-v', 'info', '-nostats', '-ss', String(from), '-t', String(to - from), '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const m = /mean_volume: (-?[\d.]+|-inf) dB/.exec(o);
  return m && m[1] !== '-inf' ? Number(m[1]) : -999;
};

// five 4 s beats: beat 2 has its own sound, beat 4 is a reveal
const beatList = [{ label: 'a' }, { label: 'b', ownSound: true }, { label: 'c' }, { label: 'd', peak: 'reveal' }, { label: 'e' }].map((b) => ({ ...b, kind: 'clip', durSec: 4 }));
const lens = [4, 4, 4, 4, 4];
const cue = { src: 'T', from: 1, to: 5, gain: -6, fadeIn: 0, fadeOut: 0, inSec: 0, underVoice: true };

test('placeMusic: a dynamic cue gets the tagged beats of its span on the timeline; a non-dynamic one gets none', () => {
  const tags = beatTags(beatList);
  assert.deepEqual(tags[1], { ownSound: true });
  const [a, b, c] = placeMusic([cue, { ...cue, dynamic: false }, { ...cue, from: 3, to: 3 }], lens, () => 100, { tags, dynamicDefault: true });
  assert.equal(a.dynamic, true);
  assert.deepEqual(a.beats, [{ start: 4, end: 8, ownSound: true }, { start: 12, end: 16, peak: 'reveal' }]);
  assert.equal(b.dynamic, false);
  assert.equal(b.beats, undefined);
  assert.deepEqual(c.beats, []);
  // the default off: a cue without its own switch is not dynamic
  assert.equal(placeMusic([cue], lens, () => 100, { tags, dynamicDefault: false })[0].dynamic, undefined);
  // readCut carries the tags
  const cut = readCut({ media: { A: '/x/a.mp4' }, beats: [{ label: 'x', src: 'A', in: 0, dur: 4, peak: 'reveal', shows: 'explain' }] });
  assert.deepEqual(beatTags(cut.beats), [{ peak: 'reveal', shows: 'explain' }]);
});

test('dynamic: the preview bed, the keyframes and the baked file all follow the one envelope', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-music-dyn-'));
  const t = tone(dir, 40);
  const speech = [{ start: 17.5, end: 19 }];
  const cut = { media: { T: t }, music: [{ ...cue }], beats: beatList, fps: 60 };
  const placed = placeMusic(cut.music, lens, () => 40, { tags: beatTags(beatList), dynamicDefault: true });
  const want = musicEnvelope(placed[0], speech, DUCK, DYN);
  // the ownSound beat (4 to 8 s) is at the floor, and the reveal (12 s) is preceded by silence
  near(dbAt(want, 6), -60);
  near(dbAt(want, 11.5), -60);
  near(dbAt(want, 20), -6);
  // preview bed (the sine's own level, then the cue's gain: -6 dB)
  const ref = rms(t, 1, 3) - 6;
  const bed = musicBed(cut, lens, path.join(dir, 'bed.wav'), { speech, duck: DUCK, dynamic: DYN });
  assert.ok(rms(bed.file, 5, 7) < -80 || rms(bed.file, 5, 7) === -999, 'silent under the ownSound beat');
  near(rms(bed.file, 1, 3), ref, 1);
  assert.ok(rms(bed.file, 11.6, 12.4) < -50 || rms(bed.file, 11.6, 12.4) === -999, 'silence around the reveal');
  near(rms(bed.file, 9, 10), ref, 1);
  near(rms(bed.file, 14, 14.8), ref, 1);
  // Resolve, keyframes: one point per envelope point, the same values
  const key = musicClips(cut, placed, { mode: 'keyframes', speech, duck: DUCK, dynamic: DYN, fps: 60, outDir: path.join(dir, 'k') });
  assert.deepEqual(key[0].points, want.map((p) => ({ frame: Math.round(p.t * 60), value: `${Number(p.db.toFixed(2))}dB` })));
  // Resolve, baked: the file's level follows the same curve
  const baked = musicClips(cut, placed, { mode: 'baked', speech, duck: DUCK, dynamic: DYN, fps: 60, outDir: path.join(dir, 'b') });
  assert.ok(rms(baked[0].file, 5, 7) < -80 || rms(baked[0].file, 5, 7) === -999);
  assert.ok(rms(baked[0].file, 11.6, 12.4) < -50 || rms(baked[0].file, 11.6, 12.4) === -999);
  near(rms(baked[0].file, 1, 3) - rms(bed.file, 1, 3), 0, 0.6);
  near(rms(baked[0].file, 14, 14.8) - rms(bed.file, 14, 14.8), 0, 0.6);
  // the cue switched off in the cut: the same bed as before, whatever the beats are tagged
  const off = musicBed({ ...cut, music: [{ ...cue, dynamic: false }] }, lens, path.join(dir, 'off.wav'), { speech, duck: DUCK, dynamic: DYN });
  near(rms(off.file, 5, 7), ref, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('continue: the second cue of a track picks up where the first stopped, with another track between', () => {
  const media = { T: '/x/t.wav', S: '/x/s.wav' };
  const beats = [10, 5, 20, 3, 4];
  const problems = [];
  const list = [
    { src: 'T', from: 1, to: 2, in: 2 },
    { src: 'S', from: 3, to: 3 },
    { src: 'T', from: 4, to: 5, in: 'continue' },
  ];
  const [a, b, c] = readMusic(list, media, 5, problems, { beatsSec: beats });
  assert.deepEqual(problems, []);
  near(c.inSec, 2 + 15);
  assert.equal(c.inContinue, true);
  assert.equal(b.inSec, 0);
  // a third cue continues from the second's resolved place
  const [, , , d] = readMusic([...list, { src: 'T', from: 5, in: 'continue' }], media, 5, [], { beatsSec: beats });
  near(d.inSec, 17 + 7);
  // the earlier cue changes: the resolved place changes
  const [, , c2] = readMusic([{ ...list[0], in: 5, to: 3 }, list[1], list[2]], media, 5, [], { beatsSec: beats });
  near(c2.inSec, 5 + 35);
  assert.notEqual(c2.inSec, c.inSec);
  // with no earlier cue of that track, a plain problem
  const bad = [];
  readMusic([{ src: 'T', from: 1, in: 'continue' }], media, 5, bad, { beatsSec: beats });
  assert.match(bad[0], /needs an earlier cue of the same track/);
  assert.equal(a.src, 'T');
});

test('continue: the speed of the beats counts, and readCut resolves it', () => {
  const raw = {
    media: { A: '/x/a.mp4', T: '/x/t.wav', S: '/x/s.wav' },
    beats: [
      { label: 'a', src: 'A', in: 0, dur: 10, speed: 2 },
      { label: 'b', src: 'A', in: 0, dur: 6 },
      { label: 'c', src: 'A', in: 0, dur: 4 },
    ],
    music: [{ src: 'T', from: 1, to: 2 }, { src: 'S', from: 2 }, { src: 'T', from: 3, in: 'continue' }],
  };
  const cut = readCut(raw);
  // beat 1 lasts 5 s on the timeline at double speed, beat 2 6 s
  near(cut.music[2].inSec, 11);
});

test('continue: when the earlier cue changes, the music hash changes with the resolved place', () => {
  const mk = (first) => ({
    media: { A: '/x/a.mp4', T: '/x/t.wav', S: '/x/s.wav' },
    fps: 60,
    beats: [1, 2, 3, 4].map((n) => ({ label: `b${n}`, src: 'A', in: 0, dur: 5 })),
    music: [first, { src: 'S', from: 3, to: 3 }, { src: 'T', from: 4, in: 'continue' }],
  });
  const h = musicHash(mk({ src: 'T', from: 1, to: 2, dynamic: false }));
  assert.equal(musicHash(mk({ src: 'T', from: 1, to: 2, dynamic: false })), h);
  assert.notEqual(musicHash(mk({ src: 'T', from: 1, to: 1, dynamic: false })), h, 'the first cue is shorter, so the second starts earlier in the track');
  assert.notEqual(musicHash(mk({ src: 'T', from: 1, to: 2, in: 3, dynamic: false })), h);
});

test('approvals: retagging peak, shows or ownSound inside a dynamic cue changes the music hash; under a non-dynamic cue it does not', () => {
  const mk = (cueExtra, tag) => ({
    media: { A: '/x/a.mp4', T: '/x/t.wav' },
    fps: 60,
    beats: [1, 2, 3, 4].map((n) => ({ label: `b${n}`, src: 'A', in: 0, dur: 5, ...(n === 2 ? tag : {}) })),
    music: [{ src: 'T', from: 1, to: 3, gain: -8, ...cueExtra }],
  });
  for (const tag of [{ peak: 'reveal' }, { shows: 'explain' }, { ownSound: true }]) {
    assert.notEqual(musicHash(mk({}, tag)), musicHash(mk({}, {})), `default cue, ${JSON.stringify(tag)}`);
    assert.notEqual(musicHash(mk({ dynamic: true }, tag)), musicHash(mk({ dynamic: true }, {})));
    assert.equal(musicHash(mk({ dynamic: false }, tag)), musicHash(mk({ dynamic: false }, {})), `non-dynamic, ${JSON.stringify(tag)}`);
  }
  assert.notEqual(musicHash(mk({}, { peak: 'reveal' })), musicHash(mk({}, { peak: 'fail' })));
  // a tag on a beat outside the cue's span does not count
  const outside = (tag) => ({ ...mk({}, {}), beats: [1, 2, 3, 4].map((n) => ({ label: `b${n}`, src: 'A', in: 0, dur: 5, ...(n === 4 ? tag : {}) })) });
  assert.equal(musicHash(outside({ peak: 'reveal' })), musicHash(outside({})));
  // no tags anywhere: the hash keeps the shape it had before dynamic music
  const old = [{ fadeIn: 0.5, fadeOut: 1, from: 1, gain: -8, inSec: 0, src: '/x/t.wav', to: 3, underVoice: false }];
  const plain = mk({}, {});
  plain.music[0].underVoice = undefined;
  const want = createHash('sha256').update(JSON.stringify([{ fadeIn: 0.5, fadeOut: 1, from: 1, gain: -8, inSec: 0, src: '/x/t.wav', to: 3 }])).digest('hex').slice(0, 16);
  assert.equal(musicHash(plain), want);
  assert.equal(old.length, 1);
});

test('musicHash counts a continued cue in the config frame rate when the cut list gives none', async () => {
  const { musicHash } = await import('../lib/cut-hash.mjs')
  // a 1.02 s beat is 30 frames (1.0 s) at 30 fps but 61 frames (1.0167 s) at 60: the continued cue starts elsewhere
  const cut = { media: { M: '/m/track.wav' }, beats: [{ label: 'a', placeholder: 1.02 }, { label: 'b', placeholder: 1 }, { label: 'c', placeholder: 2 }], music: [{ src: 'M', from: 1, to: 1 }, { src: 'M', from: 3, to: 3, in: 'continue' }] }
  const at30 = musicHash(cut, { fps: 30 })
  assert.equal(at30, musicHash({ ...cut, fps: 30 }), 'the config fps counts like the cut list fps')
  assert.notEqual(at30, musicHash(cut), 'without it the beat lengths would be counted at 60 fps')
})
