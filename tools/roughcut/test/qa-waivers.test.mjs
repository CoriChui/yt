import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { RULES, applyWaivers, changedWaivers, checkWaivers, sourceSignature, waivedErrorLines } from '../lib/qa-waivers.mjs';

const beat = (n, allow = [], why = '', extra = {}) => ({ n, label: `b${n}`, allow, why, start: 0, tlStart: 0, ...extra });
const flag = (b, rule, severity = 'error', t = 0) => ({ beat: b, rule, severity, t, evidence: rule });

test('a waiver on a privacy rule is an error that says which', () => {
  for (const a of ['privacy', 'privacy-leak', 'privacy-path']) {
    const e = checkWaivers([beat(2, [a], 'it is fine')]);
    assert.equal(e.length, 1, a);
    assert.equal(e[0].rule, 'waiver');
    assert.equal(e[0].severity, 'error');
    assert.equal(e[0].beat, 2);
    assert.match(e[0].evidence, new RegExp(`"${a}"`));
    assert.match(e[0].evidence, /privacy rules cannot be waived/);
  }
});

test('a waiver without a reason is an error', () => {
  for (const why of ['', '   ', undefined]) {
    const e = checkWaivers([beat(1, ['floating-pane'], why)]);
    assert.equal(e.length, 1);
    assert.match(e[0].evidence, /no "why"/);
    assert.match(e[0].evidence, /floating-pane/);
  }
  assert.deepEqual(checkWaivers([beat(1, ['floating-pane'], 'the pane is the subject')]), []);
});

test('an allow entry that names no known rule or family is an error', () => {
  const e = checkWaivers([beat(4, ['floating-pane', 'floting-pane', 'spot'], 'reason')]);
  assert.equal(e.length, 1);
  assert.match(e[0].evidence, /"floting-pane"/);
  assert.match(e[0].evidence, /no known rule or family/);
  assert.deepEqual(checkWaivers([beat(1, ['spot', 'camera', 'highlight'], 'ok')]), [], 'families are known');
});

test('every rule the gate can raise is known, so a waiver can name it', () => {
  for (const r of ['edge-cut', 'stuck', 'in-beat-jump', 'still-picture', 'late-element', 'same-graphic', 'loudness-step', 'near-duplicate', 'highlight-late', 'hook-audio', 'privacy-leak']) assert.ok(RULES.includes(r), r);
});

test('applyWaivers waives by rule or family, keeps the reason, and never waives privacy or a waiver error', () => {
  const beats = [beat(1, ['floating-pane', 'spot', 'privacy', 'waiver'], 'the pane is the subject'), beat(2)];
  const r = applyWaivers([flag(2, 'floating-pane', 'error', 5), flag(1, 'floating-pane', 'error', 1), flag(1, 'spot-flicker', 'error', 2), flag(1, 'edge-cut', 'error', 3), flag(1, 'privacy-leak', 'error', 4), flag(1, 'waiver', 'error', 0)], beats);
  assert.deepEqual(r.flags.map((f) => [f.beat, f.rule]), [[1, 'waiver'], [1, 'edge-cut'], [1, 'privacy-leak'], [2, 'floating-pane']]);
  assert.equal(r.waived.length, 2);
  assert.equal(r.waived[0].why, 'the pane is the subject');
});

test('waivers whose beat source changed since the last gate are listed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-waiver-'));
  const file = path.join(dir, 'rec.mp4');
  fs.writeFileSync(file, 'one');
  const beats = [beat(1, ['stuck'], 'a held result', { source: file }), beat(2, [], '', { source: file }), beat(3, ['orphan'], 'on purpose', { source: path.join(dir, 'gone.mp4') })];
  const before = Object.fromEntries(beats.filter((b) => b.allow.length).map((b) => [b.n, { label: b.label, ...sourceSignature(b.source) }]));
  assert.deepEqual(changedWaivers(beats, before), [], 'same files, nothing to list');
  fs.writeFileSync(file, 'a longer recording');
  const now = changedWaivers(beats, before);
  assert.equal(now.length, 1);
  assert.equal(now[0].beat, 1);
  assert.deepEqual(now[0].allow, ['stuck']);
  assert.equal(now[0].why, 'a held result');
  assert.match(now[0].reason, /size/);
  // same size, new modification time
  fs.writeFileSync(file, 'one');
  const t = new Date(2021, 1, 1);
  fs.utimesSync(file, t, t);
  const sig = { 1: { label: 'b1', ...sourceSignature(file) } };
  fs.writeFileSync(file, 'two');
  fs.utimesSync(file, new Date(2022, 1, 1), new Date(2022, 1, 1));
  assert.match(changedWaivers([beats[0]], sig)[0].reason, /modified/);
  // a first gate has no record: nothing is listed
  assert.deepEqual(changedWaivers(beats, {}), []);
  // a source that has gone missing is listed too
  assert.match(changedWaivers([beats[2]], { 3: { label: 'b3', size: 10, mtimeMs: 1 } })[0].reason, /missing/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('an old waiver that names the retired hf-props note is accepted and does nothing', () => {
  assert.ok(!RULES.includes('hf-props'));
  assert.deepEqual(checkWaivers([{ n: 1, label: 'x', allow: ['hf-props'], why: 'old list' }]), []);
});

test('the owner sees every waived error with its reason, and no waived warning', () => {
  const beats = [beat(1, ['floating-pane', 'pane-flicker'], 'the pane is the subject')];
  const { waived } = applyWaivers([flag(1, 'floating-pane', 'error'), flag(1, 'pane-flicker', 'warn')], beats);
  assert.deepEqual(waivedErrorLines(waived.map((f) => ({ ...f, where: 'beat 1 "b1" at 0:00.00' }))),
    ['waived error: beat 1 "b1" at 0:00.00: floating-pane: floating-pane (reason: the pane is the subject)']);
});
