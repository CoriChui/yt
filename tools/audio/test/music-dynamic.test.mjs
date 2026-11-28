// Dynamic music (one more curve in musicEnvelope) and the duck's lead. Pure functions, no files.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dbAt, musicEnvelope } from '../lib/music-duck.mjs';
import { MUSIC_DEFAULTS, musicSettings } from '../lib/music-library.mjs';

const duck = { depthDb: -12, leadSec: 0.08, attackSec: 0.15, releaseSec: 0.6, minPauseSec: 1, floorDb: -60 };
const dyn = { dropBeforeSec: 0.5, returnAfterSec: 0.8, explainExtraDb: -4 };
// a 40 s cue at 100 s, no fades, under the voice
const base = { startSec: 100, durSec: 40, gain: -8, fadeIn: 0, fadeOut: 0, underVoice: true };
const beats = [
  { start: 100, end: 110 },
  { start: 110, end: 115, ownSound: true },
  { start: 115, end: 120 },
  { start: 120, end: 125, peak: 'reveal' },
  { start: 125, end: 128, peak: 'quote', shows: 'artifact' },
  { start: 128, end: 136, shows: 'explain' },
  { start: 136, end: 140 },
];
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);

test('dynamic: under a beat with its own sound the music is at the floor, and it is back after the beat', () => {
  const p = musicEnvelope({ ...base, dynamic: true, beats }, [], duck, dyn);
  near(dbAt(p, 109.85), -8);
  near(dbAt(p, 110), -60);
  near(dbAt(p, 112.5), -60);
  near(dbAt(p, 115), -60);
  near(dbAt(p, 115.6), -8);
});

test('dynamic: a peak beat drops the music dropBeforeSec before it starts and brings it back returnAfterSec after', () => {
  const p = musicEnvelope({ ...base, dynamic: true, beats: beats.filter((b) => b.peak === 'reveal') }, [], duck, dyn);
  near(dbAt(p, 119.35), -8);
  near(dbAt(p, 119.5), -60, 1e-6);
  near(dbAt(p, 120), -60);
  near(dbAt(p, 120.8), -60);
  near(dbAt(p, 121.4), -8);
  near(dbAt(p, 130), -8);
});

test('dynamic: explain is explainExtraDb deeper under speech, and the same as before in the pauses', () => {
  const talk = [{ start: 130, end: 134 }];
  const plain = musicEnvelope({ ...base, dynamic: false, beats }, talk, duck, dyn);
  const p = musicEnvelope({ ...base, dynamic: true, beats: [beats[5]] }, talk, duck, dyn);
  near(dbAt(plain, 132), -20);
  near(dbAt(p, 132), -24);
  near(dbAt(p, 138), -8);
  // speech outside an explain beat is the usual duck
  const out = musicEnvelope({ ...base, dynamic: true, beats: [beats[5]] }, [{ start: 105, end: 108 }], duck, dyn);
  near(dbAt(out, 106), -20);
});

test('dynamic: beats with other tags, and the intro and the end, are the usual level', () => {
  const plain = musicEnvelope({ ...base, dynamic: false }, [{ start: 102, end: 104 }], duck, dyn);
  const p = musicEnvelope({ ...base, dynamic: true, beats: [beats[4], beats[6]] }, [{ start: 102, end: 104 }], duck, dyn);
  // the quote beat at 125 is a peak, so only around it does the curve differ; the intro and the end do not
  for (const t of [100, 101.9, 103, 110, 118, 140]) near(dbAt(p, t), dbAt(plain, t));
  near(dbAt(p, 125), -60);
  const quiet = musicEnvelope({ ...base, dynamic: true, beats: [{ start: 125, end: 128, shows: 'artifact' }, { start: 136, end: 140 }] }, [], duck, dyn);
  assert.deepEqual(quiet, musicEnvelope({ ...base, dynamic: false }, [], duck, dyn));
});

test('dynamic: dropOn limits the drop to the peak kinds it lists, and without it every peak drops', () => {
  const two = [{ start: 120, end: 125, peak: 'reveal' }, { start: 130, end: 135, peak: 'difference' }];
  const only = musicEnvelope({ ...base, dynamic: true, beats: two }, [], duck, { ...dyn, dropOn: ['reveal', 'fail'] });
  near(dbAt(only, 120), -60);
  near(dbAt(only, 129.5), -8);
  near(dbAt(only, 130), -8);
  near(dbAt(only, 130.8), -8);
  const all = musicEnvelope({ ...base, dynamic: true, beats: two }, [], duck, dyn);
  near(dbAt(all, 120), -60);
  near(dbAt(all, 130), -60);
});

test('dynamic: the cue switch and a missing setting both leave the usual envelope', () => {
  const plain = musicEnvelope(base, [{ start: 130, end: 134 }], duck);
  assert.deepEqual(musicEnvelope({ ...base, dynamic: false, beats }, [{ start: 130, end: 134 }], duck, dyn), plain);
  assert.deepEqual(musicEnvelope({ ...base, dynamic: true, beats }, [{ start: 130, end: 134 }], duck, undefined), plain);
  assert.notDeepEqual(musicEnvelope({ ...base, dynamic: true, beats }, [{ start: 130, end: 134 }], duck, dyn), plain);
});

test('lead: the dip starts leadSec before the first word, and the ramp ends there', () => {
  const talk = [{ start: 105, end: 109 }];
  const p = musicEnvelope(base, talk, duck);
  near(dbAt(p, 105 - 0.08 - 0.15), -8);
  near(dbAt(p, 105 - 0.08), -20);
  near(dbAt(p, 105), -20);
  near(dbAt(p, 109), -20);
  // without a lead the dip ends at the word, as before
  const none = musicEnvelope(base, talk, { ...duck, leadSec: 0 });
  near(dbAt(none, 105 - 0.08), -8 + (-12 * 0.07) / 0.15);
  near(dbAt(none, 105), -20);
  // two words 1.05 s apart are still joined or kept apart by the gap between the words, not the lead
  const two = musicEnvelope(base, [{ start: 105, end: 106 }, { start: 107.05, end: 108 }], duck);
  assert.ok(dbAt(two, 106.5) > -20, 'a pause longer than minPauseSec is kept');
});

test('settings: depthDb -12, leadSec 0.08 and the dynamic defaults, with whys in config', async () => {
  assert.equal(MUSIC_DEFAULTS.duck.depthDb, -12);
  assert.equal(MUSIC_DEFAULTS.duck.leadSec, 0.08);
  assert.deepEqual(MUSIC_DEFAULTS.dynamic, { enabled: true, dropBeforeSec: 0.5, returnAfterSec: 0.8, explainExtraDb: -4 });
  const s = musicSettings({ audio: { music: { dynamic: { enabled: false } } } });
  assert.equal(s.dynamic.enabled, false);
  assert.equal(s.dynamic.dropBeforeSec, 0.5);
  const defaults = (await import('../../../config/defaults.json', { with: { type: 'json' } })).default.audio.music;
  assert.match(defaults.duck.why.depthDb, /from -10 on 2026-11-14, owner decision D4/);
  for (const k of ['enabled', 'dropBeforeSec', 'returnAfterSec', 'explainExtraDb']) assert.ok(defaults.dynamic.why[k].length > 20, k);
  assert.ok(defaults.duck.why.leadSec.length > 20);
});
