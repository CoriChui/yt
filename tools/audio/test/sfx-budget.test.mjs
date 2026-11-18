import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BUDGET_DEFAULTS, budgetSettings, cueBudget, minuteCounts, bannedWordIn } from '../lib/sfx-budget.mjs';

const S = BUDGET_DEFAULTS;
// library cues every `step` seconds from `from`, each with a moment
const every = (n, step, from = 0, extra = {}) => Array.from({ length: n }, (_, i) => ({ at: from + i * step, file: `soft-${i}.wav`, moment: `moment ${i + 1}`, ...extra }));
const rules = (r) => r.problems.map((p) => p.rule);

test('the defaults are the owner\'s numbers (D5) and each has a why', () => {
  assert.equal(S.avgPerMin, 4);
  assert.equal(S.maxInAnyMin, 8);
  assert.equal(S.maxFirstMin, 6);
  assert.equal(S.minGapSec, 0.4);
  for (const k of ['avgPerMin', 'maxInAnyMin', 'maxFirstMin', 'minGapSec', 'quietMinutes', 'quietMax', 'bannedWords']) assert.ok(budgetSettings(null).why[k], k);
  assert.equal(budgetSettings({ audio: { sfx: { budget: { avgPerMin: 5 } } } }).avgPerMin, 5);
  assert.equal(budgetSettings({ audio: { sfx: { budget: { avgPerMin: 5 } } } }).maxInAnyMin, 8);
});

test('average: 20 cues in 5 minutes is the limit, the 21st is named', () => {
  assert.deepEqual(cueBudget(every(20, 14.5, 1), { totalSec: 300 }).problems, []);
  const r = cueBudget(every(21, 14, 1), { totalSec: 300 });
  const avg = r.problems.filter((p) => p.rule === 'sound-budget' && /on average/.test(p.text));
  assert.equal(avg.length, 1);
  assert.equal(avg[0].cue, 21);
  assert.match(avg[0].text, /21 cues in 5:00\.0 is 4\.2 a minute \(at most 4 on average\)/);
});

test('a cut under a minute counts as one minute', () => {
  assert.deepEqual(rules(cueBudget(every(4, 5, 1), { totalSec: 30 })), []);
  assert.ok(rules(cueBudget(every(5, 5, 1), { totalSec: 30 })).includes('sound-budget'));
});

test('first minute: 6 is the limit, the 7th cue is named', () => {
  const ok = [...every(6, 9, 1), ...every(10, 25, 70)];
  assert.deepEqual(cueBudget(ok, { totalSec: 600 }).problems, []);
  const r = cueBudget([...every(7, 8, 1), ...every(10, 25, 70)], { totalSec: 600 });
  const first = r.problems.filter((p) => /first 60 s/.test(p.text));
  assert.equal(first.length, 1);
  assert.equal(first[0].cue, 7);
});

test('any minute: 8 in 60 s is the limit, the 9th cue is named, and only once', () => {
  const quiet = every(4, 30, 0);
  const burst = (n) => [...quiet, ...every(n, 6, 200)];
  assert.deepEqual(cueBudget(burst(8), { totalSec: 900 }).problems, []);
  const r = cueBudget(burst(10), { totalSec: 900 });
  const any = r.problems.filter((p) => /any 60 s|within 60 s/.test(p.text));
  assert.equal(any.length, 1);
  assert.equal(any[0].cue, 4 + 9);
  assert.match(any[0].text, /from 3:20\.0/);
});

test('two cues closer than 0.4 s are a problem; 0.4 s apart is fine', () => {
  assert.deepEqual(cueBudget([{ at: 10, file: 'a.wav', moment: 'a' }, { at: 10.4, file: 'b.wav', moment: 'b' }], { totalSec: 120 }).problems, []);
  const r = cueBudget([{ at: 10, file: 'a.wav', moment: 'a' }, { at: 10.3, file: 'b.wav', moment: 'b' }], { totalSec: 120 });
  assert.deepEqual(r.problems.map((p) => [p.rule, p.cue]), [['sound-budget', 2]]);
  assert.match(r.problems[0].text, /300 ms after/);
});

test('cues are counted in time order, whatever the list order', () => {
  const r = cueBudget([{ at: 10.3, file: 'b.wav', moment: 'b' }, { at: 10, file: 'a.wav', moment: 'a' }], { totalSec: 120 });
  assert.deepEqual(r.problems.map((p) => p.cue), [1]);
});

test('a waived cue is not counted, and the waiver needs a why and a known rule', () => {
  const cues = every(7, 8, 1);
  cues[6].qa = { allow: ['sound-budget'], why: 'the title sting is the hook' };
  assert.deepEqual(cueBudget(cues, { totalSec: 600 }).problems, []);
  cues[6].qa = { allow: ['sound'], why: 'family waiver' };
  assert.deepEqual(cueBudget(cues, { totalSec: 600 }).problems, []);
  cues[6].qa = { allow: ['sound-budget'] };
  assert.deepEqual(rules(cueBudget(cues, { totalSec: 600 })), ['waiver']);
  cues[6].qa = { allow: ['sound-budgt'], why: 'typo' };
  const r = cueBudget(cues, { totalSec: 600 });
  assert.ok(r.problems.some((p) => p.rule === 'waiver' && /no known sound cue rule/.test(p.text)));
  assert.ok(r.problems.some((p) => p.rule === 'sound-budget'));
  cues[6].qa = { allow: ['privacy'], why: 'no' };
  assert.ok(cueBudget(cues, { totalSec: 600 }).problems.some((p) => p.rule === 'waiver'));
});

test('story moments only: a library cue needs a moment, a meme cue does not', () => {
  const r = cueBudget([{ at: 3, file: 'a.wav' }, { at: 9, file: 'bruh.wav', meme: 'bruh' }, { at: 15, file: 'c.wav', moment: '  ' }], { totalSec: 60 });
  assert.deepEqual(r.problems.map((p) => [p.rule, p.cue]), [['sound-moment', 1], ['sound-moment', 3]]);
  assert.match(r.problems[0].text, /which story moment/);
  const w = cueBudget([{ at: 3, file: 'a.wav', qa: { allow: ['sound-moment'], why: 'owner note 2026-11-14' } }], { totalSec: 60 });
  assert.deepEqual(w.problems, []);
});

test('typing ticks: a banned word in the file name is a problem, as a whole word only', () => {
  assert.equal(bannedWordIn('keyboardTyping_01.wav', S.bannedWords), 'keyboard');
  assert.equal(bannedWordIn('Clock Ticks 3.wav', S.bannedWords), 'tick');
  assert.equal(bannedWordIn('ticket-stub.wav', S.bannedWords), null);
  assert.equal(bannedWordIn('soft-thud.wav', S.bannedWords), null);
  const r = cueBudget([{ at: 3, file: 'ui-tick.wav', moment: 'a line lands' }], { totalSec: 60 });
  assert.deepEqual(r.problems.map((p) => [p.rule, p.cue]), [['sound-banned', 1]]);
  assert.match(r.problems[0].text, /"tick"/);
});

test('memes are left out of the errors, but the total warns past 8 in a minute', () => {
  const lib = every(6, 9, 1);
  const memes = [{ at: 4, file: 'a.wav', meme: 'a' }, { at: 14, file: 'b.wav', meme: 'b' }];
  assert.deepEqual(cueBudget([...lib, ...memes], { totalSec: 600 }), { problems: [], warnings: [] });
  const r = cueBudget([...lib, ...memes, { at: 24, file: 'c.wav', meme: 'c' }], { totalSec: 600 });
  assert.deepEqual(r.problems, []);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0].text, /9 sounds within 60 s from 0:01\.0 with the meme sounds \(6 effects, 3 memes;/);
});

test('quiet minutes: a cut of 3 minutes or more warns with fewer than two quiet minutes', () => {
  // 3 cues in each of minutes 0, 1 and 2: no quiet minute
  const busy = [0, 1, 2].flatMap((m) => every(3, 15, m * 60 + 5));
  const r = cueBudget(busy, { totalSec: 180 });
  assert.deepEqual(r.problems, []);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0].text, /0 whole minute/);
  // the same density in a 2:50 cut is not checked
  assert.deepEqual(cueBudget(busy.filter((c) => c.at < 170), { totalSec: 170 }).warnings, []);
  const calm = [...every(3, 15, 5), ...every(2, 15, 65), ...every(1, 15, 125)];
  assert.deepEqual(cueBudget(calm, { totalSec: 180 }).warnings, []);
});

test('episode 1\'s final sound plan (19 effects in 5:54) passes', () => {
  const times = [0.3, 27.62, 74.4, 111.15, 120.7, 130.89, 150.2, 168.6, 172.83, 178.85, 198.35, 203.15, 205.85, 212.9, 233.8, 248.55, 269.26, 286.66, 291.4];
  const cues = times.map((at, i) => ({ at, file: `e${i}.wav`, moment: 'a planned moment' }));
  assert.deepEqual(cueBudget(cues, { totalSec: 354 }), { problems: [], warnings: [] });
});

test('minuteCounts: cues per whole minute, waived and meme cues apart', () => {
  const cues = [{ at: 5, file: 'a.wav', moment: 'x' }, { at: 65, file: 'b.wav', moment: 'y' }, { at: 70, file: 'm.wav', meme: 'm' }, { at: 75, file: 'c.wav', moment: 'z', qa: { allow: ['sound-budget'], why: 'w' } }];
  assert.deepEqual(minuteCounts(cues, { totalSec: 130 }), [
    { minute: 0, effects: 1, memes: 0, waived: 0, left: 7 },
    { minute: 1, effects: 1, memes: 1, waived: 1, left: 7 },
    { minute: 2, effects: 0, memes: 0, waived: 0, left: 8 },
  ]);
});

test('cue times may be written as m:ss strings; a bad time is left to the cut reader', () => {
  const r = cueBudget([{ at: '0:01.0', file: 'a.wav', moment: 'a' }, { at: '0:01.2', file: 'b.wav', moment: 'b' }, { at: 'soon', file: 'c.wav', moment: 'c' }], { totalSec: 60 });
  assert.deepEqual(r.problems.map((p) => [p.rule, p.cue]), [['sound-budget', 2]]);
});

test('effectMoments: peak beats and scene changes, once each, in timeline order', async () => {
  const { effectMoments } = await import('../lib/sfx-budget.mjs');
  const cut = { beats: [
    { scene: 'S1', label: 'Hook', peak: 'reveal' },
    { scene: 'S1', label: 'Setup' },
    { scene: 'S2', label: 'Try' },
    { scene: 'S2', label: 'Fails', peak: 'fail' },
    { scene: 'S3', label: 'Joke', peak: 'joke' },
    { scene: '', label: 'Loose' },
  ] };
  const starts = [0, 5, 9, 14, 20, 26].map((start) => ({ start }));
  assert.deepEqual(effectMoments(cut, starts), [
    { beat: 1, label: 'Hook', kind: 'reveal', startSec: 0, scene: 'S1' },
    { beat: 3, label: 'Try', kind: 'scene', startSec: 9, scene: 'S2' },
    { beat: 4, label: 'Fails', kind: 'fail', startSec: 14, scene: 'S2' },
    { beat: 5, label: 'Joke', kind: 'joke', startSec: 20, scene: 'S3' },
  ]);
});

test('planStampNote: quiet on the cut stamp, one sentence for another stamp or none', async () => {
  const { planStampNote } = await import('../lib/sfx-budget.mjs');
  assert.equal(planStampNote('abc', 'abc'), null);
  assert.match(planStampNote('old', 'abc'), /made for an earlier version of this cut .*run \/yt:sfx again/);
  assert.match(planStampNote(undefined, 'abc'), /has no cut stamp/);
});

test('a sonified shot is one cue: cues with the same sonification id count once', () => {
  const son = (at, file) => ({ at, file, moment: 'the line climbs', sonification: 'growth' });
  // in a cut under a minute 4 cues is the limit: 3 library cues plus one sonified shot in three files is 4
  const lib3 = every(3, 6, 1);
  const r = cueBudget([...lib3, son(10, 'a.wav'), son(10.1, 'b.wav'), son(10.2, 'c.wav')], { totalSec: 30 });
  assert.deepEqual(rules(r).filter((x) => x === 'sound-budget'), []);
  assert.equal(minuteCounts([...lib3, son(10, 'a.wav'), son(10.1, 'b.wav')], { totalSec: 30 })[0].effects, 4);
  // 4 library cues plus one sonified shot is 5: over
  assert.ok(rules(cueBudget([...every(4, 6, 1), son(10, 'a.wav')], { totalSec: 30 })).includes('sound-budget'));
});

test('a sonification cue still has to name its moment', () => {
  const r = cueBudget([{ at: 2, file: 'graph.wav', sonification: 'growth' }], { totalSec: 30 });
  assert.deepEqual(rules(r), ['sound-moment']);
});
