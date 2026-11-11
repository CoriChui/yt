import assert from 'node:assert/strict';
import { test } from 'node:test';

import { memeBeatGains } from '../lib/meme-levels.mjs';

const config = { memes: { maxBelowVoiceDb: 6, vault: '~/MemeVault' } };
const read = {
  media: { A: '/a.mp4', M: '/m.mp4', S: '/s.mp4' },
  beats: [
    { kind: 'clip', src: 'A' },
    { kind: 'clip', src: 'M', meme: 'wow' },
    { kind: 'clip', src: 'S', meme: 'mute-one' },
    { kind: 'placeholder', meme: 'nope' },
  ],
};
const peaks = { '/a.mp4': 0, '/m.mp4': -1, '/s.mp4': -Infinity };

test('memeBeatGains: clip peak -1, voice peak -3 gives -8 dB, only for meme clips with sound', () => {
  const r = memeBeatGains(read, { config, voicePeak: -3, peakOf: (f) => peaks[f] });
  assert.deepEqual(r.gains, { 1: -8 });
  assert.equal(r.notes.length, 1);
  assert.match(r.notes[0], /wow/);
});

test('memeBeatGains: a clip already under the ceiling is not turned up', () => {
  const r = memeBeatGains(read, { config, voicePeak: 10, peakOf: (f) => peaks[f] });
  assert.equal(r.gains[1], 0);
  assert.deepEqual(r.notes, []);
});

test('no voice: meme levels as processed, one note', () => {
  const r = memeBeatGains(read, { config, voicePeak: null, peakOf: () => assert.fail('must not measure') });
  assert.deepEqual(r, { gains: {}, notes: ['no voice to compare the memes with: their levels are as processed, not checked'] });
  assert.deepEqual(memeBeatGains({ media: {}, beats: [{ kind: 'clip', src: 'A' }] }, { config, voicePeak: null }), { gains: {}, notes: [] });
});

test('memeBeatGains: a muted meme beat is not measured and gets no gain', () => {
  const measured = [];
  const r = { media: { M: '/m.mp4' }, beats: [{ kind: 'clip', src: 'M', meme: 'a', mute: true }] };
  const got = memeBeatGains(r, { config, voicePeak: -3, peakOf: (f) => (measured.push(f), 0) });
  assert.deepEqual(measured, []);
  assert.deepEqual(got, { gains: {}, notes: [] });
});

test('memeBeatGains: a clip that cannot be measured gets no gain, a note, and nothing throws', () => {
  const r = { media: { V: '/video-only.mp4' }, beats: [{ kind: 'clip', src: 'V', meme: 'b', label: 'Wow' }] };
  const got = memeBeatGains(r, { config, voicePeak: -3, peakOf: () => { throw new Error('could not measure the level of x\nmore'); } });
  assert.deepEqual(got, { gains: {}, notes: ['beat 1 "Wow": meme level not checked (could not measure the level of x)'] });
});
