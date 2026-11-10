// The QA state: which rules produced a carried flag, and per-rule severity overrides.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { applySeverity, rulesKey } from '../lib/qa-state.mjs';
import { gate, project, skip } from './qa-rules-helpers.mjs';

test('the rules key follows the QA code and the settings it reads, and nothing else', () => {
  const { config } = loadConfig(null);
  const a = rulesKey(config);
  assert.match(a, /^[0-9a-f]{40}$/);
  assert.equal(rulesKey(structuredClone(config)), a);
  const more = structuredClone(config);
  more.qa.pixels.edgeFrac = 0.5;
  assert.notEqual(rulesKey(more), a);
  const words = structuredClone(config);
  words.story.bannedWords = ['x'];
  assert.notEqual(rulesKey(words), a);
  const other = structuredClone(config);
  other.timeline.fps = 24;
  assert.equal(rulesKey(other), a);
});

test('qa.severity moves a rule up or down; privacy and waiver flags are left alone', () => {
  const flags = [
    { rule: 'camera-move', severity: 'warn' }, { rule: 'replayed-footage', severity: 'warn' },
    { rule: 'privacy-path', severity: 'error' }, { rule: 'waiver', severity: 'error' }, { rule: 'stuck', severity: 'error' },
  ];
  const out = applySeverity(flags, { 'camera-move': 'error', 'privacy-path': 'info', waiver: 'info', stuck: 'bogus' });
  assert.deepEqual(out.map((f) => f.severity), ['error', 'warn', 'error', 'error', 'error']);
  assert.deepEqual(applySeverity(flags, undefined), flags);
});

test('a --changed run checks every beat again when the QA rules changed since the state was written', { skip, timeout: 180000 }, async () => {
  const p = project();
  await gate(p, { gate: false });
  const idle = await gate(p, { gate: false, changed: true });
  assert.match(idle.meta.mode, /changed: 0 of 2 beats/);
  const statePath = path.join(p.out, 'qa', 'cut-qa-state.json');
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  assert.match(state.rules, /^[0-9a-f]{40}$/);
  fs.writeFileSync(statePath, JSON.stringify({ ...state, rules: 'older' }));
  const after = await gate(p, { gate: false, changed: true });
  assert.match(after.meta.mode, /changed: 2 of 2 beats/);
  assert.match(after.meta.mode, /rules changed/);
  assert.equal(JSON.parse(fs.readFileSync(statePath, 'utf8')).rules, state.rules);
});

test('a partial run after a rules change does not vouch for the beats it did not check', { skip, timeout: 180000 }, async () => {
  const p = project();
  await gate(p, { gate: false });
  const statePath = path.join(p.out, 'qa', 'cut-qa-state.json');
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  fs.writeFileSync(statePath, JSON.stringify({ ...state, rules: 'older' }));
  await gate(p, { gate: false, beats: [2] });
  const next = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  assert.deepEqual(Object.keys(next.beats), ['2']);
  const r = await gate(p, { gate: false, changed: true });
  assert.match(r.meta.mode, /changed: 1 of 2 beats/);
});

test('qa.severity in video.json turns a rule into an error in the report', { skip, timeout: 180000 }, async () => {
  // the note about a missing Resolve report is on every run of a fresh folder
  const plain = await gate(project(), { gate: false });
  assert.equal(plain.flags.find((f) => f.rule === 'markers').severity, 'info');
  const p = project({ video: { qa: { severity: { markers: 'error' } } } });
  const r = await gate(p, { gate: false });
  assert.equal(r.flags.find((f) => f.rule === 'markers').severity, 'error');
  assert.equal(r.ok, false);
});
