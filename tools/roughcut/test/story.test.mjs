import assert from 'node:assert/strict';
import { test } from 'node:test';

import { analyzeStory as analyze, formatReport, numbersIn, spokenWords, storyOptions, STORY_RULES } from '../lib/story.mjs';
import { loadConfig } from '../../core/lib/project.mjs';

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs';

// The thresholds live in config/defaults.json; these tests run with the foundation's own story numbers, not the
// default channel's (Agent Devlog turns the shot-length checks on).
const { config } = loadConfig(null);
config.story = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'config', 'defaults.json'), 'utf8')).story;
const analyzeStory = (cut) => analyze(cut, config.story);

const story = { artifact: 'a thing', use: 'use it', claim: 'it works' };
const clip = (o) => ({ type: 'footage', src: 'A', in: 0, dur: 10, shows: 'artifact', ...o });
const gfx = (o) => ({ type: 'graphic', src: 'g', dur: 10, ...o });
const rules = (r) => r.findings.map((f) => f.rule);
const find = (r, rule) => r.findings.find((f) => f.rule === rule);
const lvl = (r, rule) => find(r, rule)?.level;

// a cut that passes everything
// these fixtures are long beats with short lines, so the dead-opening checks stay off (openingSec 0); they have their own tests below
const good = () => ({
  story: { ...story, thresholds: { openingSec: 0, silenceLongSec: 0 } },
  beats: [
    clip({ label: 'a', dur: 10, voice: 'It works because we built it, but the first try failed, so we fixed it, then it ran, which was the goal.', goal: true, built: true, peak: 'reveal', fx: { zoom: 1 } }),
    clip({ label: 'b', dur: 10, voice: 'Then it broke, so we tried again, but it kept failing because of the wall.', peak: 'fail', fx: { chips: [['X', 'a']] } }),
    gfx({ label: 'c', shows: 'explain', dur: 10, voice: 'This is why it works, because the loop is closed, so nothing drifts.', peak: 'twist' }),
    clip({ label: 'd', dur: 10, voice: 'And so it ends, but with a result, which we then keep.', fx: { zoom: 1 } }),
  ],
});

test('a good cut has no findings and prints stats', () => {
  const r = analyzeStory(good());
  assert.deepEqual(r.findings, []);
  assert.equal(r.stats.artifactPct, 75);
  assert.equal(r.stats.explainPct, 25);
  assert.equal(r.stats.firstArtifactSec, 0);
  assert.equal(r.stats.goalSec, 0);
  assert.equal(r.stats.peaks.length, 3);
});

test('timeline seconds use dur or placeholder over speed', () => {
  const r = analyzeStory({ story, beats: [clip({ label: 'a', dur: 10, speed: 0.5 }), { label: 'b', shows: 'card', placeholder: 4 }] });
  assert.equal(r.stats.totalSec, 24);
  assert.equal(r.stats.artifactPct, 83.3);
});

test('artifact-share: warn below 30, error below 20, thresholds overridable', () => {
  const mk = (a, p, th) => ({ story: { ...story, thresholds: th }, beats: [clip({ label: 'a', dur: a }), clip({ label: 'p', shows: 'process', dur: p })] });
  assert.equal(find(analyzeStory(mk(30, 70)), 'artifact-share'), undefined);
  assert.equal(lvl(analyzeStory(mk(25, 75)), 'artifact-share'), 'warn');
  assert.equal(lvl(analyzeStory(mk(10, 90)), 'artifact-share'), 'error');
  assert.equal(find(analyzeStory(mk(10, 90, { artifactShareError: 5, artifactShareWarn: 8 })), 'artifact-share'), undefined);
});

test('artifact-first: first artifact beat must start by 20 s', () => {
  const c = good();
  c.beats.unshift(clip({ label: 'p', shows: 'process', dur: 25 }));
  const r = analyzeStory(c);
  assert.equal(lvl(r, 'artifact-first'), 'warn');
  assert.equal(find(r, 'artifact-first').beats[0].start, 25);
  assert.equal(lvl(analyzeStory({ story, beats: [clip({ label: 'p', shows: 'process' })] }), 'artifact-first'), 'warn');
});

test('artifact-last: artifact or a card over the artifact in the last two beats', () => {
  const c = good();
  c.beats.push({ label: 'end', shows: 'card', type: 'card', dur: 3 }, { label: 'end2', shows: 'card', type: 'card', dur: 3 });
  assert.equal(lvl(analyzeStory(c), 'artifact-last'), 'warn');
  c.beats[5].over = 'artifact';
  assert.equal(find(analyzeStory(c), 'artifact-last'), undefined);
});

test('goal-early: error if missing, warn if late, ok by 30 s', () => {
  const c = good();
  delete c.beats[0].goal;
  assert.equal(lvl(analyzeStory(c), 'goal-early'), 'error');
  c.beats[3].goal = true; // starts at 30 s
  assert.equal(find(analyzeStory(c), 'goal-early'), undefined);
  c.beats.push(clip({ label: 'e', goal: true }));
  c.beats[3].goal = false;
  assert.equal(lvl(analyzeStory(c), 'goal-early'), 'warn');
});

test('peaks: need three beats with two types, and the report says where they sit', () => {
  const c = good();
  c.beats[1].peak = 'reveal';
  c.beats[2].peak = 'reveal';
  const r = analyzeStory(c);
  assert.equal(lvl(r, 'peaks'), 'warn');
  assert.equal(find(r, 'peaks').beats.length, 3);
  assert.match(find(r, 'peaks').detail, /0:20\.0 reveal/); // one timeline time format everywhere: m:ss.s
  delete c.beats[2].peak;
  assert.equal(lvl(analyzeStory(c), 'peaks'), 'warn');
});

test('status-line: five words or fewer and no peak', () => {
  const c = good();
  c.beats[3].voice = 'Built.';
  c.beats[1].voice = 'Eight of eight. Three for three.'; // 8 words with the peak
  const r = analyzeStory(c);
  assert.deepEqual(find(r, 'status-line').beats.map((b) => b.n), [4]);
  c.beats[3].peak = 'joke';
  assert.equal(find(analyzeStory(c), 'status-line'), undefined);
  c.beats[3].voice = 'Judged. Three for three.'; // 5 words
  c.beats[3].peak = undefined;
  assert.equal(find(analyzeStory(c), 'status-line').beats.length, 1);
});

test('connectives: rate per 1,000 spoken words', () => {
  const c = good();
  for (const b of c.beats) b.voice = 'We ran the thing and it printed a result and we saved it.';
  const r = analyzeStory(c);
  assert.equal(lvl(r, 'connectives'), 'warn');
  assert.equal(r.stats.connectivesPer1000, 0);
  assert.equal(analyzeStory(good()).stats.connectivesPer1000 > 100, true);
});

test('number-without-picture: numerals and spoken numbers must be on screen', () => {
  const c = good();
  c.beats[0].voice = 'It took 12 seconds and thirty-three minutes, because it fails.';
  let r = analyzeStory(c);
  assert.match(find(r, 'number-without-picture').detail, /12, 33/);
  c.beats[0].verify = ['passed: 12 of 12'];
  c.beats[0].numbersShown = [33];
  r = analyzeStory(c);
  assert.equal(find(r, 'number-without-picture'), undefined);
  c.beats[0].numbersShown = undefined;
  c.beats[0].fx = { chips: [['33 RUNS', 'x']] };
  assert.equal(find(analyzeStory(c), 'number-without-picture'), undefined);
});

test('number-without-picture is an error, and names the beat', () => {
  const c = good();
  c.beats[1].voice = 'It ran 40 times because we asked, but then it stopped.';
  const f = find(analyzeStory(c), 'number-without-picture');
  assert.equal(f.level, 'error');
  assert.equal(f.beats[0].n, 2);
});

test('number-without-picture: plain rates from the allow list need no picture, a bare count still does', () => {
  const c = good();
  c.beats[0].voice = 'It redraws sixty times a second because the loop is tight, but nothing else moves, so it stays calm, then it ends, which is fine.';
  assert.equal(find(analyzeStory(c), 'number-without-picture'), undefined);
  c.beats[0].voice = 'It runs at twenty-four frames per second and two hundred times a second, because we asked, but it is fine, so we keep it, then we go, which is it.';
  assert.equal(find(analyzeStory(c), 'number-without-picture'), undefined);
  c.beats[0].voice = 'It ran sixty times because we asked, but it is fine, so we keep it, then we go, which is it.';
  assert.match(find(analyzeStory(c), 'number-without-picture').detail, /60/);
  // a number next to an allowed phrase is still checked
  c.beats[0].voice = 'It ran 40 percent, sixty times a second, because we asked, but it is fine, so we keep it, then we go, which is it.';
  assert.match(find(analyzeStory(c), 'number-without-picture').detail, /40/);
  assert.doesNotMatch(find(analyzeStory(c), 'number-without-picture').detail, /60/);
});

test('number-without-picture: a bare count of things needs no picture, a measurement still does', () => {
  const tail = ', because we asked, but it is fine, so we keep it, then we go, which is it.';
  const c = good();
  for (const ok of ['It ran a hundred lines', 'It ran three agents', 'It ran 40 files', 'It ran forty-seven tries']) {
    c.beats[0].voice = ok + tail;
    assert.equal(find(analyzeStory(c), 'number-without-picture'), undefined, ok);
  }
  for (const bad of ['It took 40 seconds', 'It took 2 minutes', 'It took 3 hours', 'It took 5 days', 'It took 9 weeks', 'It took 300 ms', 'It cost 40 dollars', 'It was 3 times faster', 'It got 40 points', 'It shipped 3 versions', 'It used 40 percent', 'It ran 40']) {
    c.beats[0].voice = bad + tail;
    assert.match(find(analyzeStory(c), 'number-without-picture')?.detail ?? '', /\d/, bad);
  }
  c.beats[0].voice = 'It ran 3 agents for 40 seconds' + tail;
  const d = find(analyzeStory(c), 'number-without-picture').detail;
  assert.match(d, /40/);
  assert.doesNotMatch(d, /\b3\b/);
});

test('number-without-picture: the allow list is config, and a bad pattern says so', () => {
  const c = good();
  c.beats[0].voice = 'It has seven lanes, because we said so, but it is fine, so we keep it, then we go, which is it.';
  assert.ok(find(analyze(c, { ...config.story, numberAllow: [] }), 'number-without-picture'));
  assert.equal(find(analyze(c, { ...config.story, numberAllow: ['{number} lanes'] }), 'number-without-picture'), undefined);
  assert.throws(() => analyze(c, { ...config.story, numberAllow: ['(unclosed'] }), /numberAllow/);
});

test('number-without-picture: text a motion shot draws or OCR reads on the beat counts as shown', () => {
  const c = good();
  c.beats[2].voice = 'It took 12 seconds, because it fails, but it is fine, so we keep it, then we go, which is it.';
  assert.ok(find(analyzeStory(c), 'number-without-picture'));
  assert.equal(find(analyze(c, { ...config.story, shownText: { 3: '12 seconds' } }), 'number-without-picture'), undefined);
});

test('number-without-picture: number words split by punctuation are two numbers, not their sum', () => {
  const c = good();
  c.beats[0].voice = 'Round two: one short story.';
  c.beats[0].numbersShown = ['2'];
  assert.equal(find(analyzeStory(c), 'number-without-picture'), undefined);
  assert.deepEqual(numbersIn('Round two: one short story.'), [2]);
  assert.deepEqual(numbersIn('Ten. Nine, eight'), [10, 9, 8]);
  assert.deepEqual(numbersIn('two one'), [2]);
  assert.deepEqual(numbersIn('twenty-one, one hundred and five, two thousand twenty six'), [21, 105, 2026]);
});

test('numbersIn: two number words are a year only in the "nineteen eighty-six" shape', () => {
  assert.deepEqual(numbersIn('eleven twelve'), [11, 12]);
  assert.deepEqual(numbersIn('ten twenty'), [10, 20]);
  assert.deepEqual(numbersIn('nineteen eighty-six'), [1986]);
  assert.deepEqual(numbersIn('twenty twenty-six'), [2026]);
  assert.deepEqual(numbersIn('nineteen ninety'), [1990]);
});

test('number-without-picture: a digit fused to letters (3D, 4K, mp4, H264) is not a spoken count', () => {
  const c = good();
  c.beats[0].voice = 'A camera in 3D space.';
  assert.equal(find(analyzeStory(c), 'number-without-picture'), undefined);
  assert.deepEqual(numbersIn('3D, 4K, an mp4 in H264'), []);
  // on screen it still counts, so "12s" in a picture shows the 12 the voice says
  c.beats[0].voice = 'It took 12 seconds.';
  assert.equal(find(analyze(c, { ...config.story, shownText: { 1: 'took 12s' } }), 'number-without-picture'), undefined);
});

test('number-without-picture: a real count next to a fused code is still caught', () => {
  const c = good();
  c.beats[0].voice = 'It took 40 seconds to render one 4K frame.';
  assert.match(find(analyzeStory(c), 'number-without-picture')?.detail ?? '', /^said but not shown: 40$/);
});

test('numbersIn and spokenWords', () => {
  assert.deepEqual(numbersIn('82,922 numbers, 3.5 s and twenty-one'), [82922, 3.5, 21]);
  assert.deepEqual(numbersIn('One judge run, one wrong. Thirty-three drops to eighteen'), [33, 18]);
  assert.deepEqual(numbersIn('two hundred and five'), [205]);
  assert.equal(spokenWords('Eight of eight. 82,922 numbers.'), 3 + 5 + 1);
});

test('plain-footage-narration: footage over 6 s with voice and no pointing fx', () => {
  const c = good();
  c.beats[3].fx = undefined;
  assert.equal(lvl(analyzeStory(c), 'plain-footage-narration'), 'warn');
  c.beats[3].fx = { cropTop: 0.03 }; // a crop does not point at anything
  assert.equal(lvl(analyzeStory(c), 'plain-footage-narration'), 'warn');
  c.beats[3].fx = { target: [1, 2] };
  assert.equal(find(analyzeStory(c), 'plain-footage-narration'), undefined);
  c.beats[3].fx = undefined;
  c.beats[3].held = 'CAPTURE: ONE PICTURE EVERY FEW SECONDS';
  assert.equal(find(analyzeStory(c), 'plain-footage-narration'), undefined);
  c.beats[3].held = undefined;
  c.beats[3].dur = 6;
  assert.equal(find(analyzeStory(c), 'plain-footage-narration'), undefined);
});

test('explain-designed: a motion beat, or footage with an annotating fx', () => {
  const c = good();
  c.beats[2] = clip({ label: 'c', shows: 'explain', voice: 'x' });
  assert.equal(lvl(analyzeStory(c), 'explain-designed'), 'error');
  c.beats[2].fx = { chips: [['A', 'b']] };
  assert.equal(find(analyzeStory(c), 'explain-designed'), undefined);
  c.beats[2] = { label: 'c', shows: 'explain', type: 'card', dur: 5 };
  assert.equal(lvl(analyzeStory(c), 'explain-designed'), 'error');
});

test('end-card: trailing cards over 6 s need the artifact behind them', () => {
  const c = good();
  c.beats.push({ label: 'e1', shows: 'card', type: 'graphic', dur: 4 }, { label: 'e2', shows: 'card', type: 'graphic', dur: 4 });
  assert.equal(lvl(analyzeStory(c), 'end-card'), 'warn');
  c.beats[5].over = 'artifact';
  assert.equal(find(analyzeStory(c), 'end-card'), undefined);
  c.beats[4].over = 'artifact';
  assert.equal(find(analyzeStory(c), 'end-card'), undefined);
});

test('untagged: listed, shares count only tagged beats, and an untagged cut skips share rules', () => {
  const c = good();
  c.beats.push({ label: 'u', type: 'graphic', dur: 100 });
  const r = analyzeStory(c);
  assert.equal(find(r, 'untagged').beats.length, 1);
  assert.match(find(r, 'untagged').detail, /1 of 5/);
  assert.equal(r.stats.artifactPct, 75);
  const none = analyzeStory({ story, beats: [{ label: 'u', type: 'graphic', dur: 10 }] });
  assert.ok(rules(none).includes('untagged'));
  assert.ok(!rules(none).includes('artifact-share'));
  assert.ok(!rules(none).includes('artifact-first'));
});

test('bad shows or peak values are errors; a missing story block warns', () => {
  const c = good();
  c.beats[0].shows = 'thing';
  c.beats[1].peak = 'wow';
  assert.equal(find(analyzeStory(c), 'bad-field').level, 'error');
  assert.equal(analyzeStory(c).findings.filter((f) => f.rule === 'bad-field').length, 2);
  c.story = undefined;
  assert.equal(lvl(analyzeStory(c), 'story-missing'), 'warn');
});

test('built-first: the thing this episode built must show by 20 s, not only the original', () => {
  const ok = analyzeStory({ story, beats: [clip({ label: 'original', dur: 10 }), clip({ label: 'ours', dur: 10, built: true })] });
  assert.equal(ok.stats.firstBuiltSec, 10);
  assert.ok(!rules(ok).includes('built-first'));
  const late = analyzeStory({ story, beats: [clip({ label: 'original', dur: 25 }), clip({ label: 'ours', dur: 5, built: true })] });
  assert.equal(lvl(late, 'built-first'), 'warn');
  assert.match(find(late, 'built-first').detail, /0:25/);
  assert.equal(lvl(analyzeStory({ story, beats: [clip({ label: 'original' })] }), 'built-first'), 'warn');
});

test('status-line: a voice made only of very short sentences is a status line', () => {
  const r = analyzeStory({ story, beats: [clip({ label: 'a', voice: 'Eight of eight. Three for three.' }), clip({ label: 'b', voice: 'Twelve of twelve, including the six it had never seen.' })] });
  const f = find(r, 'status-line');
  assert.deepEqual(f.beats.map((b) => b.label), ['a']);
});

test('reading-time: on-screen words that need longer than the beat is on screen warn, with the beat and times', () => {
  const c = good();
  c.beats[2] = gfx({ label: 'c', shows: 'explain', dur: 3, voice: 'This is why it works, because the loop is closed, so nothing drifts.', peak: 'twist' });
  const read = { 3: 'one two three four five six seven eight nine ten' };
  const f = find(analyze(c, { ...config.story, readText: read }), 'reading-time');
  assert.equal(f.level, 'warn');
  assert.equal(f.beats[0].n, 3);
  assert.match(f.detail, /10 words/);
  assert.match(f.detail, /need 5\.3 s/);
  assert.match(f.detail, /0:20\.0 to 0:23\.0/);
});

test('reading-time: enough time, no words, or no readText passed is no finding; thresholds override', () => {
  const c = good();
  assert.equal(find(analyze(c, { ...config.story, readText: { 1: 'one two three' } }), 'reading-time'), undefined);
  assert.equal(find(analyze(c, config.story), 'reading-time'), undefined);
  c.beats[0].dur = 3;
  const slow = { ...config.story, readText: { 1: 'one two three four five six' } };
  assert.equal(lvl(analyze(c, slow), 'reading-time'), 'warn');
  assert.equal(find(analyze({ ...c, story: { ...story, thresholds: { readBaseSec: 0.5, readWordsPerSec: 6 } } }, slow), 'reading-time'), undefined);
});

test('story: meme beats are not counted as untagged', () => {
  const cut = good();
  cut.beats.push(clip({ label: 'joke', shows: undefined, meme: 'wow' }), clip({ label: 'bare', shows: undefined }));
  const r = analyzeStory(cut);
  assert.equal(r.stats.untagged, 1);
  assert.match(find(r, 'untagged').detail, /^1 of /);
  assert.deepEqual(find(r, 'untagged').beats.map((b) => b.label), ['bare']);
});

test('Short thresholds: no goal beat is fine, the last beat must show the artifact, and the length must fit', () => {
  const T = { ...config.story.thresholds, ...config.shorts.story.thresholds, lengthSec: [15, 40] };
  const beats = [{ label: 'a', placeholder: 10, shows: 'process', peak: 'fail' }, { label: 'b', placeholder: 10, shows: 'artifact', peak: 'reveal' }];
  const ok = analyze({ beats }, { ...config.story, thresholds: T });
  assert.equal(ok.findings.filter((f) => f.level === 'error').length, 0, JSON.stringify(ok.findings.filter((f) => f.level === 'error')));
  const short = analyze({ beats: [beats[0]] }, { ...config.story, thresholds: T });
  assert.ok(short.findings.some((f) => f.rule === 'ends-on-artifact' && f.level === 'error' && /the last beat shows process; a Short ends on the artifact/.test(f.detail)));
  assert.ok(short.findings.some((f) => f.rule === 'length' && f.level === 'error' && /the cut is 0:10\.0 long; a Short runs 15 to 40 s/.test(f.detail)));
  assert.ok(analyze({ beats }, { ...config.story }).findings.some((f) => f.rule === 'goal-early' && f.level === 'error'), 'the long video still needs a goal beat');
});

const withVoice = (n, voice) => { const c = good(); c.beats[n].voice = voice + ' ' + c.beats[n].voice; return c };

test('hook-phrase: throat-clearing in the first 20 s is a warning that names the phrase and the time', () => {
  const r = analyzeStory(withVoice(0, 'Welcome back.'));
  assert.equal(lvl(r, 'hook-phrase'), 'warn');
  assert.match(find(r, 'hook-phrase').detail, /"welcome back" at 0:00/);
  assert.deepEqual(find(r, 'hook-phrase').beats.map((b) => b.n), [1]);
});

test('hook-phrase: curly apostrophes and capitals still match; after 20 s it is quiet', () => {
  assert.equal(lvl(analyzeStory(withVoice(1, 'LET’S GET STARTED.')), 'hook-phrase'), 'warn');
  assert.ok(!rules(analyzeStory(withVoice(2, 'Welcome back.'))).includes('hook-phrase'));
});

const late = (sec) => ({ ...good(), beats: [clip({ label: 'pre', shows: 'process', dur: sec }), ...good().beats] });

test('promise-first: an artifact first seen between 10 and 20 s is a warning that names the time', () => {
  const r = analyzeStory(late(15));
  assert.equal(lvl(r, 'promise-first'), 'warn');
  assert.match(find(r, 'promise-first').detail, /0:15.*10 s/);
  assert.deepEqual(find(r, 'promise-first').beats.map((b) => b.n), [2]);
  assert.ok(!rules(r).includes('artifact-first'));
});

test('promise-first: past 20 s only artifact-first fires; a Short never gets it', () => {
  const r = analyzeStory(late(25));
  assert.ok(rules(r).includes('artifact-first') && !rules(r).includes('promise-first'));
  assert.ok(!rules(analyze(late(15), { ...config.story, thresholds: { ...config.story.thresholds, artifactFirstBy: 2 } })).includes('promise-first'));
});

test('ending-phrase: ending words before the last story beat are a warning with the time', () => {
  const c = withVoice(1, 'To wrap up,');
  c.beats[3].dur = 40;
  const r = analyzeStory(c);
  assert.equal(lvl(r, 'ending-phrase'), 'warn');
  assert.match(find(r, 'ending-phrase').detail, /"to wrap up" at 0:10/);
});

test('ending-phrase: on the last story beat, or after it, it is quiet', () => {
  assert.ok(!rules(analyzeStory(withVoice(3, 'In conclusion,'))).includes('ending-phrase'));
});

test('ending-phrase: a normal close before the final artifact shot is quiet', () => {
  const c = withVoice(2, 'So, to wrap up: it works, mostly.');
  assert.ok(!rules(analyzeStory(c)).includes('ending-phrase'));
  c.beats[3].dur = 40;
  assert.ok(!rules(analyzeStory(c)).includes('ending-phrase'), 'on the last peak beat it stays quiet even in a long cut');
});

const dense = 'Orchestration frameworks coordinate asynchronous processes automatically. '.repeat(12).trim();

test('long-sentence: a sentence over 25 spoken words names its beat and length', () => {
  const r = analyzeStory(withVoice(1, 'So we ' + Array(26).fill('ran').join(' ') + '.'));
  assert.equal(lvl(r, 'long-sentence'), 'warn');
  assert.match(find(r, 'long-sentence').detail, /28 spoken words at 0:10.*25/);
});

test('reading-level: dense voice over 50 words warns with the score and up to 3 beats', () => {
  const c = good(); c.beats[0].voice = dense; c.beats[1].voice = dense;
  const f = find(analyzeStory(c), 'reading-level');
  assert.equal(f.level, 'warn');
  assert.match(f.detail, /reading score \d+ .*wanted 45 or lower/);
  assert.ok(f.beats.length >= 1 && f.beats.length <= 3);
});

test('reading-level: quiet under 50 spoken words and on a cut with no voice', () => {
  const c = good(); c.beats.forEach((b) => delete b.voice); c.beats[0].voice = dense.slice(0, 80);
  const r = analyzeStory(c);
  assert.ok(!rules(r).includes('reading-level'));
  assert.doesNotMatch(r.findings.map((f) => f.detail).join(' '), /NaN/);
  const none = good(); none.beats.forEach((b) => delete b.voice);
  assert.doesNotMatch(analyzeStory(none).findings.map((f) => f.detail).join(' '), /NaN/);
});

const full = (cut) => analyze(cut, storyOptions({ ...config, pace: 'medium' }));

test('voice-stock: an em-dash or a stock phrase in a voice line is a warning at its time', () => {
  const r = full(withVoice(1, 'It was a game-changer \u2014 truly.'));
  const f = r.findings.filter((x) => x.rule === 'voice-stock');
  assert.equal(f.length, 2);
  assert.ok(f.every((x) => x.level === 'warn' && /at 0:10/.test(x.detail)));
});

test('voice-stock: honest spoken words are skipped', () => {
  assert.ok(!rules(full(withVoice(1, "It didn't run perfectly."))).includes('voice-stock'));
});

test('reading score measures letters only, not punctuation', () => {
  const c = { story, beats: [clip({ voice: 'Mostly. Orange. Purple. Silver. '.repeat(15).trim(), dur: 60, peak: 'reveal', goal: true })] };
  assert.equal(analyzeStory(c).findings.find((f) => f.rule === 'reading-level'), undefined);
});

test('voice-stock: "first try" is skipped on voice lines, and good() stays clean with the full options', () => {
  // good() holds 10 s shots on purpose; shot length per pace is tested under "pace:" below
  assert.deepEqual(full(good()).findings.filter((f) => f.rule !== 'shot-length'), []);
});

test('shot lengths: the readout always shows, and defaults warn about nothing', () => {
  const r = analyzeStory({ story, beats: [clip({ label: 'a', dur: 1 }), clip({ label: 'b', dur: 1.5 }), clip({ label: 'c', dur: 3 }), clip({ label: 'd', dur: 9 })] });
  assert.equal(r.stats.medianShotSec, 2.25);
  assert.equal(r.stats.shortShots, 2);
  assert.equal(r.stats.shortShotPct, 50);
  assert.equal(r.stats.shortShotSec, 2);
  assert.ok(!rules(r).includes('shot-length'));
  assert.match(formatReport(r), /shots: median 2\.25 s, 2 of 4 \(50%\) under 2 s/);
});

test('shot lengths: thresholds from the cut or the config turn the warning on', () => {
  const beats = [clip({ label: 'a', dur: 6 }), clip({ label: 'b', dur: 8 }), clip({ label: 'c', dur: 10 })];
  const r = analyze({ story: { ...story, thresholds: { shotMedianMaxSec: 4, shortShotMinPct: 20 } }, beats }, config.story);
  const found = r.findings.filter((f) => f.rule === 'shot-length');
  assert.ok(found.every((f) => f.level === 'warn'));
  assert.match(found[0].detail, /median shot is 8 s, above the 4 s limit/);
  assert.match(found[1].detail, /beat 3 is one 10 s shot at 0:14\.0: split it at a cut point.*fx\.zoom.*yt cut focus --only 3/);
  assert.match(found[2].detail, /0% of shots are under 2 s, below the 20% minimum.*beat 3 at 0:14\.0/);
  assert.equal(found.length, 3);
  const g = analyze({ story: { ...story, thresholds: { shotMedianMaxSec: 3 } }, beats: [gfx({ label: 'g', dur: 12 })] }, config.story);
  assert.match(g.findings.filter((f) => f.rule === 'shot-length').at(-1).detail, /beat 1 is one 12 s shot at 0:00\.0: split it into two designed shots/);
  const ok = analyze({ story: { ...story, thresholds: { shotMedianMaxSec: 9, shortShotMinPct: 0 } }, beats }, config.story);
  assert.ok(!rules(ok).includes('shot-length'));
});

test('shot lengths: the config ships with the checks off', () => {
  assert.equal(config.story.thresholds.shotMedianMaxSec, null);
  assert.equal(config.story.thresholds.shortShotMinPct, null);
  assert.equal(config.story.thresholds.shortShotSec, 2);
});

test('replays: the voice must call a replay one, and replay beats keep card order', () => {
  const opts = { ...config.story, cardIds: ['R1', 'R2', 'R3'] };
  const said = (cut) => analyze(cut, opts);
  // back-to-back beats of one card are one replay; one line saying it is enough
  const ok = said({ story, beats: [clip({ replayOf: 'R1', voice: 'Here is a replay of the first road.' }), clip({ replayOf: 'R1', voice: 'Then the bridge.' }), clip({ replayOf: 'R3', voice: 'And again, the river.' })] });
  assert.deepEqual(rules(ok).filter((r) => r.startsWith('replay')), []);
  const unsaid = said({ story, beats: [clip({ replayOf: 'R2', voice: 'The road gets wider.' })] });
  assert.equal(lvl(unsaid, 'replay-unsaid'), 'warn');
  assert.match(find(unsaid, 'replay-unsaid').detail, /R2 at 0:00/);
  const order = said({ story, beats: [clip({ replayOf: 'R3', voice: 'A replay.' }), clip({ voice: 'live' }), clip({ replayOf: 'R1', voice: 'Again.' })] });
  assert.equal(lvl(order, 'replay-order'), 'warn');
  assert.match(find(order, 'replay-order').detail, /R1 at 0:20\.0 comes after the replay of R3 at 0:00\.0/);
  // a replayOf that names no card is a warning, and the replay word is not "replayable" by accident
  const ghost = said({ story, beats: [clip({ replayOf: 'R9', voice: 'A replayable thing.' })] });
  assert.equal(lvl(ghost, 'replay-card'), 'warn');
  assert.equal(lvl(ghost, 'replay-unsaid'), 'warn');
  // with no card list, order goes by the card number and no card is called unknown
  const bare = analyze({ story, beats: [clip({ replayOf: 'R10', voice: 'replay' }), clip({ replayOf: 'R9', voice: 'replay' })] }, config.story);
  assert.equal(lvl(bare, 'replay-order'), 'warn');
  assert.equal(find(bare, 'replay-card'), undefined);
});

// ---- dead opening (owner, 2026-12-10: "the hook part super boring, the shots are static, nothing haapening on the
// screen, a lot of long silences, no excitement whatsoever") ----
const opening = (beats, media = { A: '/x/run.mp4', S: '/x/shot.png', T: '/x/steam-still.mp4' }) => ({ story: { ...story, thresholds: {} }, media, beats });
const talk = (n) => Array.from({ length: n }, () => 'word').join(' ');

test('opening-silence: a stretch over 1 s with no voice and no designed motion in the first minute is a warning', () => {
  // 12 words at 165 wpm is 4.4 s of voice from 0.25 to 4.65; the beat runs to 10 s, so 5.35 s is silent
  const r = analyzeStory(opening([clip({ src: 'A', dur: 10, voice: talk(12), shows: 'artifact', goal: true })]));
  const f = r.findings.filter((x) => x.rule === 'opening-silence');
  assert.equal(f.length, 1);
  assert.equal(f[0].level, 'warn');
  assert.match(f[0].detail, /5\.4 s|5\.3 s/);
  assert.match(f[0].detail, /0:04|0:05/);
});

test('opening-silence: a designed shot, the artifact own sound, a short pause and anything after the first minute are fine', () => {
  const v = talk(12);
  const designed = analyzeStory(opening([clip({ src: 'A', dur: 4.6, voice: v }), gfx({ dur: 6 })]));
  assert.equal(find(designed, 'opening-silence'), undefined);
  const own = analyzeStory(opening([clip({ src: 'A', dur: 4.6, voice: v }), clip({ src: 'A', dur: 6, ownSound: true })]));
  assert.equal(find(own, 'opening-silence'), undefined);
  const pause = analyzeStory(opening([clip({ src: 'A', dur: 5.4, voice: v })]));
  assert.equal(find(pause, 'opening-silence'), undefined);
  const late = analyzeStory(opening([clip({ src: 'A', dur: 65, voice: talk(170) }), clip({ src: 'A', dur: 20 })]));
  assert.equal(find(late, 'opening-silence'), undefined);
});

test('opening-static: a still image or a frozen clip over 2 s in the first minute is a warning, with the fix', () => {
  const r = analyzeStory(opening([clip({ src: 'S', dur: 3, voice: talk(8) }), clip({ src: 'T', dur: 2.5, voice: talk(6) }), clip({ src: 'A', dur: 3, voice: talk(8) })]));
  const f = r.findings.filter((x) => x.rule === 'opening-static');
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].beats.map((b) => b.n), [1, 2]);
  assert.match(f[0].detail, /still/);
  assert.match(f[0].detail, /punch in|footage|motion/);
});

test('opening-static: a push-in, a designed shot, a short still and a still after the first minute are fine', () => {
  const v = talk(8);
  const zoom = analyzeStory(opening([clip({ src: 'S', dur: 3, voice: v, fx: { zoom: 1.5, target: 'x' } })]));
  assert.equal(find(zoom, 'opening-static'), undefined);
  const short = analyzeStory(opening([clip({ src: 'S', dur: 1.8, voice: v })]));
  assert.equal(find(short, 'opening-static'), undefined);
  const flagged = analyzeStory(opening([clip({ src: 'A', dur: 61, voice: talk(165) }), clip({ src: 'S', dur: 5, voice: v })]));
  assert.equal(find(flagged, 'opening-static'), undefined);
  const marked = analyzeStory(opening([clip({ src: 'A', dur: 3, voice: v, still: true })]));
  assert.ok(find(marked, 'opening-static'));
});

test('the opening checks are in STORY_RULES and their settings have a why in config', () => {
  assert.ok(STORY_RULES.includes('opening-silence') && STORY_RULES.includes('opening-static'));
  for (const k of ['openingSec', 'silenceMaxSec', 'staticShotMaxSec']) {
    assert.equal(typeof config.story.thresholds[k], 'number', k);
    assert.match(config.story.why[k], /owner|2026-12-10/i, k);
  }
});

// ---- pace: the video's pick (yt pace) sets the shot-length numbers ----
import { resolvePace } from '../../core/lib/pace.mjs';

const withPace = (extra) => storyOptions({ ...config, ...extra });
const longBeats = () => [clip({ label: 'a', dur: 6 }), clip({ label: 'b', dur: 6 }), clip({ label: 'c', dur: 6 })];
const shotLen = (r) => r.findings.filter((f) => f.rule === 'shot-length');

test('pace: a 6 s median warns at fast and medium, and is fine at slow', () => {
  const run = (pace) => analyze({ story, beats: longBeats() }, withPace({ pace }));
  assert.match(shotLen(run('fast'))[0].detail, /median shot is 6 s, above the 3 s limit/);
  assert.match(shotLen(run('medium'))[0].detail, /median shot is 6 s, above the 5 s limit/);
  assert.deepEqual(shotLen(run('slow')), []);
});

test('pace: a 4 s median is too slow for fast only, and short-shot share counts at fast and medium but not slow', () => {
  const beats = [clip({ label: 'a', dur: 4 }), clip({ label: 'b', dur: 4 }), clip({ label: 'c', dur: 4 })];
  const run = (pace) => shotLen(analyze({ story, beats }, withPace({ pace }))).map((f) => f.detail).join('\n');
  assert.match(run('fast'), /above the 3 s limit/);
  assert.match(run('fast'), /0% of shots are under 2 s, below the 30% minimum/);
  assert.match(run('medium'), /0% of shots are under 2 s, below the 15% minimum/);
  assert.doesNotMatch(run('medium'), /median shot/);
  assert.equal(run('slow'), '');
});

test('pace: with none set the check warns once and uses medium, not fast', () => {
  const r = analyze({ story, beats: [clip({ label: 'a', dur: 4 }), clip({ label: 'b', dur: 1 }), clip({ label: 'c', dur: 1 })] }, withPace({}));
  const found = shotLen(r);
  assert.equal(found.length, 1);
  assert.match(found[0].detail, /no pace is picked.*uses medium.*yt pace set/);
  assert.equal(resolvePace({ ...config }).level, 'medium');
  // a 4 s median passes at medium (it would warn at fast)
  assert.ok(!found.some((f) => /median shot/.test(f.detail)));
});

test('pace: a cut\'s own story.thresholds win over the pace', () => {
  const r = analyze({ story: { ...story, thresholds: { shotMedianMaxSec: 9 } }, beats: longBeats() }, withPace({ pace: 'fast' }));
  assert.ok(!shotLen(r).some((f) => /median shot/.test(f.detail)));
});

test('pace: options without a pace (no storyOptions) keep the old behaviour and add no warning', () => {
  assert.deepEqual(shotLen(analyzeStory({ story, beats: longBeats() })), []);
});

test('long-silence: a stretch with no voice over 3 s warns in a draft, errors in a final, and a quiet reason clears it', () => {
  const mk = (extra = {}) => ({
    story: { ...story, thresholds: { openingSec: 0 } },
    beats: [
      clip({ label: 'a', dur: 3, voice: 'It runs.' }),
      clip({ label: 'b', dur: 5, ...extra }),
      clip({ label: 'c', dur: 3, voice: 'Done.' }),
    ],
  });
  const draft = analyze(mk(), config.story);
  assert.equal(lvl(draft, 'long-silence'), 'warn');
  assert.match(find(draft, 'long-silence').detail, /no voice line/);
  assert.equal(lvl(analyze(mk(), { ...config.story, final: true }), 'long-silence'), 'error');
  assert.equal(find(analyze(mk({ quiet: 'the result sits on screen' }), config.story), 'long-silence'), undefined);
  assert.equal(find(analyze(mk({ voice: 'And then this happens right here in the middle of it.' }), config.story), 'long-silence'), undefined);
});
