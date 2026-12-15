import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frozenRun, frozenVerdict } from '../lib/qa-frozen.mjs';
import { lapseWaivers, beatFingerprint } from '../lib/qa-waivers.mjs';
import { stillVerdict, stillStretch } from '../lib/qa-extra.mjs';

const W = 16;
const H = 9;
const N = W * H;
// 10 fps clip: `moving` frames that change, then `still` identical frames
function clip(moving, still) {
  const count = moving + still;
  const buf = new Uint8Array(count * N);
  for (let k = 0; k < count; k++) {
    const base = k < moving ? (k % 2 ? 200 : 20) : 90;
    buf.fill(base, k * N, (k + 1) * N);
  }
  return { buf, n: N, count, w: W, h: H, fps: 10 };
}

test('a 2.3 s repeated last frame is a frozen-frame error where still-picture (3 s) passes it', () => {
  const g = clip(20, 23);
  const beat = { shows: 'artifact', len: 4.3, voice: '' };
  assert.equal(stillVerdict(beat, stillStretch(g, 0, g.count), false), null);
  const run = frozenRun(g, 0, g.count);
  assert.ok(run.sec >= 2.2 && run.sec <= 2.4, `run ${run.sec}`);
  assert.equal(frozenVerdict(beat, run, false).severity, 'error');
});

test('a 1.2 s freeze warns, a moving clip and a held label pass', () => {
  assert.equal(frozenVerdict({ shows: 'artifact', len: 3 }, frozenRun(clip(20, 13), 0, 33), false).severity, 'warn');
  const g = clip(30, 0);
  assert.equal(frozenVerdict({ shows: 'artifact', len: 3 }, frozenRun(g, 0, g.count), false), null);
  const run = frozenRun(clip(10, 30), 0, 40);
  assert.equal(frozenVerdict({ shows: 'artifact', held: 'WINS', len: 4 }, run, true), null);
  assert.equal(frozenVerdict({ shows: 'artifact', held: 'WINS', len: 4 }, run, false).severity, 'error');
});

test('a still or freeze waiver lapses when the beat changed since the last gate', () => {
  const r = { src: 'HOLD_38', in: 0, dur: 2.284 };
  const mk = (rr) => ({ n: 32, label: 'hold', allow: ['still-picture', 'inner-source-cut'], why: 'planned hold', source: null, fp: beatFingerprint(rr, { src: 'HOLD_38' }) });
  const last = { 32: { label: 'hold', fp: beatFingerprint(r, { src: 'HOLD_38' }) } };
  assert.deepEqual(lapseWaivers([mk(r)], last).lapsed, []);
  const res = lapseWaivers([mk({ ...r, dur: 2.4 })], last);
  assert.equal(res.lapsed.length, 1);
  assert.deepEqual(res.lapsed[0].rules, ['still-picture']);
  assert.deepEqual(res.beats[0].allow, ['inner-source-cut']);
  // a beat the last gate never saw keeps its waiver
  assert.deepEqual(lapseWaivers([mk(r)], {}).lapsed, []);
});

import { checkReplyCardVoice } from '../lib/qa-reply-voice.mjs';
import { draftFlags } from '../lib/qa-voice.mjs';

const card = (beat) => ({ beat, shot: { name: `card-${beat}`, composition: 'MsgCard', props: { rec: { who: 'CLAUDE', clock: '1:41' } } } });
test('a reply card with no voice is an error; a line, a voiceSpan or a written silent reason clears it', () => {
  const th = { scenes: ['MsgCard'] };
  const none = [{ voice: '' }, { voice: '' }];
  const f = checkReplyCardVoice([card(2)], none, th);
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, 'reply-card-silent');
  assert.equal(f[0].severity, 'error');
  assert.match(f[0].evidence, /CLAUDE 1:41/);
  assert.equal(checkReplyCardVoice([card(2)], [{ voice: '' }, { voice: 'They bite.' }], th).length, 0);
  assert.equal(checkReplyCardVoice([card(2)], [{ voice: 'Look.', voiceSpan: 1 }, { voice: '' }], th).length, 0);
  assert.equal(checkReplyCardVoice([card(2)], [{ voice: '' }, { voice: '', silent: 'game sound carries it' }], th).length, 0);
  assert.equal(checkReplyCardVoice([card(2)], [{ voice: '' }, { voice: '', silent: true }], th).length, 1);
  assert.equal(checkReplyCardVoice([{ beat: 1, shot: { composition: 'StripCard', props: {} } }], none, th).length, 0);
});

test('a draft build warns on it, a final stops', () => {
  const [f] = checkReplyCardVoice([card(1)], [{ voice: '' }], { scenes: ['MsgCard'] });
  assert.equal(draftFlags([f])[0].severity, 'warn');
  assert.equal(f.severity, 'error');
});
