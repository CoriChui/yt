// yt cut story's by-ear rules (fragments, gapped-clause, gag-list, bare-possessive, squeeze, shot-fit) on a cut: they fire on
// the what-if-boss-ai night cut's pattern (2026-12-07) and stay quiet on a cut whose lines are whole sentences.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs';
import { analyzeStory, formatReport } from '../lib/story.mjs';

const STORY = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'config', 'defaults.json'), 'utf8')).story;
const run = (beats, o = {}) => analyzeStory({ story: { artifact: 'a', use: 'b', claim: 'c' }, beats }, { ...STORY, ...o });
const rules = (r) => r.findings.map((f) => f.rule);
const shot = (voice, dur = 2.2) => ({ type: 'graphic', src: 'g', dur, voice });

// the night cut: one short piece per 2.0 to 2.5 s shot
const NIGHT = ['You tape your mouse to a fan.', 'He brings a woodpecker.', 'She brings a drill.', 'Day one.', 'No work got done.', 'Double.', 'A cardboard you.', "It can't tell.", 'Hers waves.', 'On a string.', 'A mannequin.', 'In his suit.', 'A dog.', 'In a tie.']

const PROSE = [
  'On Monday you walk into the office and find a screen where your manager used to sit.',
  'It says good morning and asks how you slept, which nobody has ever asked you here.',
  'Then it tells the team it counts every click.',
  'You click once, because you have real work to do.',
  'Your neighbour clicks twice to be polite, and the new guy tapes his mouse to a desk fan.',
  'The boss is thrilled and puts his name on the big board by the door.',
  'Nobody does any real work that day.',
  'On Tuesday the list of tasks is twice as long, so you need a plan.',
  'You build a cardboard copy of yourself and leave it at your desk.',
  'The camera never notices.',
  'By lunch the whole floor is cardboard.',
];

test('the night cut fires fragments, bare-possessive and shot-fit, and the report prints the fragment share', () => {
  const r = run(NIGHT.map((v) => shot(v)));
  for (const id of ['fragments', 'bare-possessive', 'shot-fit']) assert.ok(rules(r).includes(id), id);
  assert.ok(r.findings.every((f) => !['fragments', 'gapped-clause', 'gag-list', 'bare-possessive', 'squeeze', 'shot-fit'].includes(f.rule) || f.level === 'warn'));
  const fit = r.findings.find((f) => f.rule === 'shot-fit');
  assert.match(fit.detail, /beats 1 to 14/);
  assert.match(fit.detail, /cut the shots to the line/);
  assert.ok(r.stats.fragmentPct > 20);
  assert.match(formatReport(r), /sentences with no verb/);
});

test('a gag list and a gapped clause are found on the beat their sentence starts in', () => {
  const r = run([shot('So you click once.', 5), shot('You tape your mouse to a fan, he brings a woodpecker,', 4), shot('and she, a drill.', 3)]);
  assert.equal(r.findings.find((f) => f.rule === 'gag-list').beats[0].n, 2);
  assert.equal(r.findings.find((f) => f.rule === 'gapped-clause').beats[0].n, 2);
});

test('a cut of whole sentences on shots of their own length fires none of the by-ear rules', () => {
  const r = run(PROSE.map((v, i) => shot(v, 3 + (i % 4) * 1.5)));
  assert.deepEqual(rules(r).filter((x) => ['fragments', 'gapped-clause', 'gag-list', 'bare-possessive', 'squeeze', 'shot-fit'].includes(x)), []);
});

test('shot-fit is off with fitRunBeats null, and breaks on a long line or a shot of another length', () => {
  assert.ok(!rules(run(NIGHT.map((v) => shot(v)), { thresholds: { ...STORY.thresholds, fitRunBeats: null } })).includes('shot-fit'));
  const beats = NIGHT.map((v, i) => shot(v, i % 3 === 0 ? 4 : 2.2));
  assert.ok(!rules(run(beats)).includes('shot-fit'));
});

test('squeeze names the readings yt audio script flags, with their pace', () => {
  const r = run([shot('One two three four five six seven eight nine ten eleven twelve.', 2), shot('It ends here.', 4)], { tooFast: [{ n: 1, words: 12, sec: 2, wpm: 360 }], maxWpm: 180 });
  const f = r.findings.find((x) => x.rule === 'squeeze');
  assert.equal(f.beats[0].n, 1);
  assert.match(f.detail, /360 words a minute, over 180/);
});
