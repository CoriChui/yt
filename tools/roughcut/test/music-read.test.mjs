import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { readCut } from '../lib/cut.mjs';
import { fileSeconds, musicBed, placeMusic, readMusic } from '../lib/music.mjs';

const media = { A: '/x/a.mp4', T: '/x/title.wav', S: '/x/sting.wav' };

test('readMusic: checks src, beat numbers and ranges; defaults the fades', () => {
  const problems = [];
  const cues = readMusic([{ src: 'T', from: 1, to: 2, gain: -8 }, { src: 'S', from: 3 }], media, 3, problems);
  assert.deepEqual(problems, []);
  assert.deepEqual(cues[0], { src: 'T', from: 1, to: 2, gain: -8, fadeIn: 0.5, fadeOut: 1, inSec: 0 });
  assert.equal(cues[1].to, null);
  const bad = [];
  readMusic([{ src: 'Q', from: 0 }, { src: 'T', from: 2, to: 1 }, { src: 'T', from: 1, gain: 20 }], media, 3, bad);
  assert.equal(bad.length, 4, bad.join('\n'));
  assert.deepEqual(readMusic(undefined, media, 3, []), []);
});

test('readCut carries the music; a bad cue is reported with the other problems', () => {
  const cut = readCut({ media: { A: '/x/a.mp4', T: '/x/t.wav' }, beats: [{ label: 'one', src: 'A', in: 0, dur: 2 }], music: [{ src: 'T', from: 1 }] });
  assert.equal(cut.music.length, 1);
  assert.throws(() => readCut({ media: { A: '/x/a.mp4' }, beats: [{ label: 'one', src: 'A', in: 0, dur: 2 }], music: [{ src: 'T', from: 1 }] }), /music cue 1: src "T"/);
});

