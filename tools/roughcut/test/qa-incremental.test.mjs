// An incremental QA run: a beat that did not change is carried over, a changed beat is read again, a beat next to a changed
// one gets the rules that compare beats, --full and --final read everything.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { beatSig, modeLine, qaMode, withMode } from '../lib/qa-incremental.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';
import { gate, project, skip } from './qa-rules-helpers.mjs';

const T = { skip, timeout: 240000 };
const inc = { gate: false, changed: true };
const count = (r, rule) => r.flags.filter((f) => f.rule === rule).length;

test('the mode: a plain run is incremental; --full, --final, --baseline and --beats read what they name', () => {
  assert.equal(qaMode({ changed: true }), 'incremental');
  assert.equal(qaMode({}), 'full');
  assert.equal(qaMode({ changed: true, full: true }), 'full');
  assert.equal(qaMode({ changed: true, final: true }), 'full');
  assert.equal(qaMode({ changed: true, beats: [2] }), 'beats');
  assert.equal(withMode({ changed: true, final: true }).changed, false);
  assert.equal(withMode({ changed: true }).changed, true);
});

test('a beat key follows the beat itself and its cues, not where it sits in time', () => {
  const beat = { label: 'One', src: 'A', in: 0, dur: 3, voice: 'a line' };
  assert.equal(beatSig(beat, [{ file: 'x.wav', rel: 1.2 }]), beatSig({ ...beat }, [{ file: 'x.wav', rel: 1.2 }]));
  assert.notEqual(beatSig(beat), beatSig({ ...beat, voice: 'another line' }));
  assert.notEqual(beatSig(beat), beatSig({ ...beat, dur: 2 }));
  assert.notEqual(beatSig(beat, [{ file: 'x.wav', rel: 1.2 }]), beatSig(beat, [{ file: 'x.wav', rel: 1.5 }]));
  assert.notEqual(beatSig(beat, [{ file: 'x.wav', rel: 1.2 }]), beatSig(beat, []));
});

test('the first line says the mode and how many beats were read and carried over', () => {
  assert.equal(modeLine({ mode: 'incremental', scanned: 3, total: 120 }), 'incremental: 3 beats scanned, 117 beats carried over');
  assert.equal(modeLine({ mode: 'incremental', scanned: 1, total: 2, noEarlier: true }), 'incremental: 1 beat scanned, 1 beat carried over, no earlier run');
  assert.equal(modeLine({ mode: 'full', scanned: 2, total: 2, why: '--full' }), 'full: 2 beats scanned (--full)');
});

test('an unchanged beat is carried over with its flags, so the counts still cover the whole video', T, async () => {
  const p = project();
  const first = await gate(p, { gate: false }, 'path /Users/someone/x');
  assert.ok(first.meta.counts.error > 0);
  assert.equal(first.meta.scanned, 2);
  const idle = await gate(p, inc, 'path /Users/someone/x');
  assert.match(idle.meta.modeLine, /^incremental: 0 beats scanned, 2 beats carried over/);
  assert.equal(idle.meta.scanned, 0);
  assert.equal(idle.meta.carriedOver, 2);
  assert.equal(idle.meta.counts.error, first.meta.counts.error);
  assert.equal(idle.meta.counts.warn, first.meta.counts.warn);
});

test('a changed beat is read again and a retime that only moves a later beat in time is not a change', T, async () => {
  const p = project();
  await gate(p, { gate: false });
  // beat 1 gets shorter: its own entry changed, beat 2 only starts earlier
  const raw = JSON.parse(fs.readFileSync(p.file, 'utf8'));
  raw.beats[0].dur = 2.5;
  p.write(raw);
  const r = await gate(p, inc);
  assert.match(r.meta.mode, /changed: 1 of 2 beats/);
  assert.equal(r.meta.scanned, 1);
  // a new voice line on beat 2 is a change of beat 2 alone
  raw.beats[1].voice = 'a new line';
  p.write(raw);
  const v = await gate(p, inc);
  assert.match(v.meta.mode, /changed: 1 of 2 beats/);
  assert.match(v.meta.modeLine, /1 beat scanned, 1 beat carried over/);
});

test('a beat next to a changed beat gets the rules that compare beats', T, async () => {
  const p = project();
  // both halves of the preview are the same still picture
  const prev = path.join(p.out, 'preview', 'cut-focus.mp4');
  ffFixture(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30,trim=duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-vf', 'select=eq(n\\,0),loop=-1:1,trim=duration=6,setpts=N/30/TB', '-pix_fmt', 'yuv420p', '-shortest', prev]);
  const first = await gate(p, { gate: false });
  assert.equal(count(first, 'near-duplicate'), 1, 'the two beats look the same');
  // nothing changed: the flag is carried
  assert.equal(count(await gate(p, inc), 'near-duplicate'), 1);
  // the picture of beat 1 changes (and its entry): beat 2 is compared with it again and is no longer a copy
  ffFixture(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-pix_fmt', 'yuv420p', '-shortest', prev]);
  const raw = JSON.parse(fs.readFileSync(p.file, 'utf8'));
  raw.beats[0].note = 'a new look';
  p.write(raw);
  const r = await gate(p, inc);
  assert.equal(r.meta.scanned, 1);
  assert.equal(count(r, 'near-duplicate'), 0, 'beat 2 was not read, but compared with the changed beat 1');
});

test('--full reads every beat; --final reads every beat even after a partial or an out-of-date run', T, async () => {
  const p = project();
  await gate(p, { gate: false });
  const full = await gate(p, { gate: false, changed: true, full: true });
  assert.match(full.meta.modeLine, /^full: 2 beats scanned \(--full\)/);
  assert.equal(full.meta.carriedOver, 0);
  // a partial run leaves a state of one beat; a final still reads both
  await gate(p, { gate: false, beats: [2] });
  const fin = await gate(p, { gate: false, changed: true, final: true });
  assert.match(fin.meta.modeLine, /^full: 2 beats scanned \(the final gate reads every beat\)/);
  assert.equal(fin.meta.carriedOver, 0);
  // an out-of-date state (the QA rules changed) is no help to a final either, and an incremental run reads everything
  const statePath = path.join(p.out, 'qa', 'cut-qa-state.json');
  const older = () => fs.writeFileSync(statePath, JSON.stringify({ ...JSON.parse(fs.readFileSync(statePath, 'utf8')), rules: 'older' }));
  older();
  assert.equal((await gate(p, { gate: false, changed: true, final: true })).meta.scanned, 2);
  older();
  assert.equal((await gate(p, inc)).meta.scanned, 2);
});

test('a draft run does not hand its softened flags to a plain run: the beats are read again', T, async () => {
  const p = project();
  await gate(p, { gate: false, draft: true });
  const idleDraft = await gate(p, { ...inc, draft: true });
  assert.equal(idleDraft.meta.scanned, 0);
  const plain = await gate(p, inc);
  assert.equal(plain.meta.scanned, 2);
});
