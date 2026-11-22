import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { checkClaims, localTime } from '../lib/claims.mjs';
import { validate } from '../../core/lib/validate.mjs';

// times are built in the machine's local zone, so the tests hold in any zone
const iso = (h, m, s = 0) => new Date(2026, 10, 9, h, m, s).toISOString();
const moments = [
  { id: 'm-aaa', at: iso(22, 18, 29), side: 'obs', kind: 'marker', text: 'agent starts on the timer' },
  { id: 'm-bbb', at: iso(22, 25, 59), side: 'agent', kind: 'turn-done', text: 'Bash ran 4 min: read the spec' },
  { id: 'm-ccc', at: iso(22, 21, 11), side: 'agent', kind: 'prompt', text: 'Build the countdown timer' },
];
const files = { 'notes/run.log': 'ok 12 tests\nfail 0\nran 12 seconds\nall done in 3.2 s\n' };
const readFile = (p) => (p in files ? files[p] : null);
const config = { picture: { ignoreWords: ['I'] }, story: { numberAllow: ['{number} times a second'] }, voice: { claimTol: { minuteSec: 60, secondSec: 2 } } };
const run = (lines, claims, over = {}) => checkClaims({ lines, claims, moments, readFile, config, ...over });
const obs = (says, source, extra = {}) => ({ says, basis: 'observed', source, ...extra });

test('a claim that matches its moment and file passes with no problems', () => {
  const r = run(
    { A: 'The agent started at 22:18, and 12 tests passed.', B: 'It ran for 4 min.' },
    {
      A: [obs('started at 22:18', { moment: 'm-aaa' }), obs('12 tests passed', { file: 'notes/run.log', quote: 'ok 12 tests' })],
      B: [obs('4 min', { moment: 'm-bbb' })],
    },
  );
  assert.deepEqual(r, { errors: [], warnings: [] });
});

test('a number that is not in the cited text is an error', () => {
  const r = run({ A: 'It passed 13 tests.' }, { A: [obs('13 tests', { file: 'notes/run.log', quote: 'ok 12 tests' })] });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /A: claim 1.*13.*not in the cited text/);
});

test('a time that is outside the tolerance of the cited moment is an error, inside it is fine', () => {
  const bad = run({ A: 'It started at 22:21.' }, { A: [obs('at 22:21', { moment: 'm-aaa' })] });
  assert.match(bad.errors[0], /22:21.*m-aaa.*22:18:29/);
  const sec = run({ A: 'It started at 22:18:29.' }, { A: [obs('at 22:18:29', { moment: 'm-aaa' })] });
  assert.deepEqual(sec.errors, []);
  const off = run({ A: 'It started at 22:18:40.' }, { A: [obs('at 22:18:40', { moment: 'm-aaa' })] });
  assert.equal(off.errors.length, 1);
  const wide = run({ A: 'It started at 22:18:40.' }, { A: [obs('at 22:18:40', { moment: 'm-aaa' })] }, { config: { ...config, voice: { claimTol: { minuteSec: 60, secondSec: 20 } } } });
  assert.deepEqual(wide.errors, []);
});

test('a time works from a plain timestamp in the local zone, and a bad timestamp is an error', () => {
  const t = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  const stamp = t(new Date(2026, 10, 9, 22, 18, 29));
  assert.equal(stamp, '2026-11-09 22:18:29');
  assert.deepEqual(run({ A: 'At 22:18 it began.' }, { A: [obs('At 22:18', { at: stamp })] }).errors, []);
  assert.match(run({ A: 'At 22:18 it began.' }, { A: [obs('At 22:18', { at: 'last tuesday' })] }).errors[0], /timestamp/);
});

test('localTime prints the local clock', () => {
  assert.equal(localTime(new Date(2026, 10, 9, 22, 18, 29).getTime()), '22:18:29');
});

test('a time in the line with only a file as the source must be in the cited text', () => {
  files['notes/t.log'] = 'started 22:18\n';
  assert.deepEqual(run({ A: 'At 22:18 it began.' }, { A: [obs('At 22:18', { file: 'notes/t.log', quote: 'started 22:18' })] }).errors, []);
  assert.match(run({ A: 'At 22:19 it began.' }, { A: [obs('At 22:19', { file: 'notes/t.log', quote: 'started 22:18' })] }).errors[0], /22:19/);
  delete files['notes/t.log'];
});

test('a moment id that is not in moments.json, a missing file and a quote not in the file are errors', () => {
  assert.match(run({ A: 'x' }, { A: [obs('x', { moment: 'm-zzz' })] }).errors[0], /m-zzz.*not in moments\.json/);
  assert.match(run({ A: 'x' }, { A: [obs('x', { file: 'nope.log' })] }).errors[0], /nope\.log.*does not exist/);
  assert.match(run({ A: 'x' }, { A: [obs('x', { file: 'notes/run.log', quote: 'ok 99 tests' })] }).errors[0], /quote is not in notes\/run\.log/);
});

test('the quote match ignores case and line breaks', () => {
  assert.deepEqual(run({ A: 'It said fail 0.' }, { A: [obs('fail 0', { file: 'notes/run.log', quote: 'OK 12 tests  fail 0' })] }).errors, []);
});

test('no moments.json is a warning, not an error, and the other checks still run', () => {
  const r = run({ A: 'It started.' }, { A: [obs('started', { moment: 'm-aaa' })] }, { moments: null });
  assert.deepEqual(r.errors, []);
  assert.match(r.warnings[0], /no moments\.json/);
});

test('the moment kind and side the claim names must match', () => {
  assert.deepEqual(run({ A: 'You typed the prompt.' }, { A: [obs('typed the prompt', { moment: 'm-ccc', side: 'agent', kind: 'prompt' })] }).errors, []);
  assert.match(run({ A: 'You typed the prompt.' }, { A: [obs('typed the prompt', { moment: 'm-aaa', kind: 'prompt' })] }).errors[0], /kind is "marker", not "prompt"/);
});

test('a name must be in the cited text', () => {
  assert.deepEqual(run({ A: 'Then `timer.js` ran.' }, { A: [obs('`timer.js`', { moment: 'm-bbb', quote: undefined })] }).errors.length, 1);
  assert.deepEqual(run({ A: 'The agent starts on the timer.' }, { A: [obs('starts on the timer', { moment: 'm-aaa' })] }).errors, []);
});

test('a claim whose words are not in the line, and a claim for a beat with no line, are errors', () => {
  assert.match(run({ A: 'Hello.' }, { A: [obs('goodbye', { moment: 'm-aaa' })] }).errors[0], /not in the line/);
  assert.match(run({ A: 'Hello.' }, { B: [obs('x', { moment: 'm-aaa' })] }).errors[0], /B: no voice line/);
});

test('a number or name with no claim is a warning; allowed rates and a lone "one" are not', () => {
  const r = run({ A: 'It ran 12 tests with Vitest.', B: 'It ticks sixty times a second, one by one.' }, {});
  assert.deepEqual(r.errors, []);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /A: said with no claim: 12, Vitest/);
});

test('a number covered by a claim on the same line is not warned about', () => {
  const r = run({ A: 'It ran 12 tests.' }, { A: [obs('12 tests', { file: 'notes/run.log', quote: 'ok 12 tests' })] });
  assert.deepEqual(r, { errors: [], warnings: [] });
});

test('a derived claim needs how, skips the number match, and an unapproved one is a warning', () => {
  const d = { says: 'about three minutes', basis: 'derived', how: '22:25:59 minus 22:21:11 is 4:48, so about five; the owner said three by the cast', source: [{ moment: 'm-ccc' }, { moment: 'm-bbb' }] };
  const r = run({ A: 'It took about three minutes.' }, { A: [d] });
  assert.deepEqual(r.errors, []);
  assert.match(r.warnings[0], /derived claim.*not approved/);
  assert.deepEqual(run({ A: 'It took about three minutes.' }, { A: [{ ...d, approved: true, words: 'fine, say about three' }] }), { errors: [], warnings: [] });
  assert.match(run({ A: 'It took about three minutes.' }, { A: [{ ...d, how: '' }] }).errors[0], /how/);
});

test('a derived claim still needs its moments to exist', () => {
  const d = { says: 'three', basis: 'derived', how: 'x', approved: true, words: 'ok', source: [{ moment: 'm-nope' }] };
  assert.match(run({ A: 'Three.' }, { A: [d] }).errors[0], /m-nope/);
});

test('a source with no moment, file or time, and a claim with no source, are errors', () => {
  assert.match(run({ A: 'x' }, { A: [obs('x', {})] }).errors[0], /moment, a file or a timestamp/);
  assert.match(run({ A: 'x' }, { A: [{ says: 'x', basis: 'observed' }] }).errors[0], /no source/);
});

test('an observed number with only a timestamp as the source has nothing to match', () => {
  assert.match(run({ A: 'It ran 12 tests.' }, { A: [obs('12 tests', { at: '2026-11-09 22:18:29' })] }).errors[0], /12.*nothing to match/);
});

test('the schema wants the owner words when a claim is approved, and rejects other keys', () => {
  const ok = { A: [{ says: 'x', basis: 'observed', source: { moment: 'm-1' }, approved: true, words: 'yes' }] };
  assert.deepEqual(validate('voice-claims', ok), []);
  assert.ok(validate('voice-claims', { A: [{ says: 'x', basis: 'observed', source: { moment: 'm-1' }, approved: true }] }).length > 0);
  assert.ok(validate('voice-claims', { A: [{ says: 'x', basis: 'guess', source: { moment: 'm-1' } }] }).length > 0);
  assert.ok(validate('voice-claims', { A: [{ says: 'x', basis: 'observed', source: { moment: 'm-1' }, extra: 1 }] }).length > 0);
  assert.ok(validate('voice-claims', { A: [{ says: 'x', basis: 'derived', source: { moment: 'm-1' } }] }).length > 0, 'derived needs how');
});

// ---- the commands ----
const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs');
function folder(extra) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-claims-'));
  const w = (k, v) => {
    fs.mkdirSync(path.dirname(path.join(root, k)), { recursive: true });
    fs.writeFileSync(path.join(root, k), typeof v === 'string' ? v : JSON.stringify(v));
  };
  w('video.json', { slug: 'v', title: 'Claims try', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: path.join(root, 'out') } });
  w('cut.json', { beats: [{ label: 'Run', voice: 'The agent ran for 12 seconds.' }, { label: 'Quiet' }] });
  w('moments/moments.json', moments);
  w('notes/run.log', files['notes/run.log']);
  for (const [k, v] of Object.entries(extra)) w(k, v);
  return root;
}
const cmd = (root, args) => spawnSync('node', [yt, 'voice', ...args], { cwd: root, encoding: 'utf8' });

test('yt voice claims passes a good manifest and prints the count', () => {
  const root = folder({ 'voice-claims.json': { Run: [obs('12 seconds', { file: 'notes/run.log', quote: 'ran 12 seconds' })] } });
  const r = cmd(root, ['claims']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /1 claim on 1 line/);
});

test('yt voice claims exits 1 on a contradiction and 0 on a warning alone', () => {
  let root = folder({ 'voice-claims.json': { Run: [obs('12 seconds', { file: 'notes/run.log', quote: 'ran 99 seconds' })] } });
  let r = cmd(root, ['claims']);
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /quote is not in/);
  root = folder({});
  r = cmd(root, ['claims']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /warning: Run: said with no claim: 12/);
});

test('yt cut honesty runs the claims check too', () => {
  const root = folder({ 'voice-claims.json': { Run: [obs('12 seconds', { file: 'notes/run.log', quote: 'ran 99 seconds' })] } });
  const r = spawnSync('node', [yt, 'cut', 'honesty'], { cwd: root, encoding: 'utf8' });
  assert.match(r.stdout + r.stderr, /quote is not in/);
});

// first person: an "I" line needs an owner event as the source of that part of the line
const ownerMoments = [
  { id: 'm-own1', at: iso(22, 30, 0), side: 'agent', kind: 'prompt', text: 'make the timer count down' },
  { id: 'm-own2', at: iso(22, 31, 0), side: 'obs', kind: 'marker', text: 'it broke' },
  { id: 'm-own3', at: iso(22, 32, 0), side: 'obs', kind: 'hand-marker', text: 'Unnamed' },
  { id: 'm-ag1', at: iso(22, 33, 0), side: 'agent', kind: 'turn-done', text: 'I fixed the timer' },
  { id: 'm-ag2', at: iso(22, 34, 0), side: 'agent', kind: 'correction', text: 'I was wrong' },
  { id: 'm-rec', at: iso(22, 35, 0), side: 'obs', kind: 'recording', text: 'recording started' },
];
const fpFiles = { ...files, 'voice-changes.json': JSON.stringify([{ from: 'a', to: 'b', v: 1, words: 'keep the I line, I said it' }]) };
const fp = (lines, claims, over = {}) =>
  checkClaims({ lines, claims, moments: ownerMoments, readFile: (p) => (p in fpFiles ? fpFiles[p] : null), config, ...over });
const own = (says, source, extra = {}) => ({ says, basis: 'observed', source, ...extra });

test('first person: an I line with no claim is an error', () => {
  const r = fp({ A: 'I asked for a timer.' }, {});
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /A: .*first person.*"I"/);
});

test('first person: a claim on a typed prompt or an OBS marker covers the I', () => {
  assert.deepEqual(fp({ A: 'I asked for a timer.' }, { A: [own('I asked for a timer', { moment: 'm-own1' })] }).errors, []);
  assert.deepEqual(fp({ A: 'Then I hit the marker.' }, { A: [own('I hit the marker', { moment: 'm-own2' })] }).errors, []);
  assert.deepEqual(fp({ A: 'Then I hit the marker.' }, { A: [own('I hit the marker', { moment: 'm-own3' })] }).errors, []);
});

test('first person: an agent turn or a recording event never covers an I', () => {
  for (const id of ['m-ag1', 'm-ag2', 'm-rec']) {
    const r = fp({ A: 'I fixed the timer.' }, { A: [own('I fixed the timer', { moment: id })] });
    assert.equal(r.errors.length, 1, id);
    assert.match(r.errors[0], /not an owner event/);
  }
});

test('first person: the claim must cover the words that say I', () => {
  const r = fp({ A: 'I asked for a timer. The agent built it.' }, { A: [own('The agent built it', { moment: 'm-own1' })] });
  assert.equal(r.errors.length, 1);
});

test('first person: all forms are caught, my and me too', () => {
  for (const line of ["I'm done.", "I've seen it.", "I'd say so.", 'That is my timer.', 'It gave me a bug.', 'I’m back.']) {
    assert.equal(fp({ A: line }, {}).errors.length, 1, line);
  }
});

test('first person: other words that contain i, my or me do not count', () => {
  for (const line of ['It is a mime and limitless.', 'The timer ran, it is Items and Image.', 'The Roman numeral stays.']) {
    assert.deepEqual(fp({ A: line }, {}).errors, [], line);
  }
});

test('first person: an I inside quotes is on-screen text and does not count', () => {
  assert.deepEqual(fp({ A: 'The screen says "I give up" and then it stops.' }, {}).errors, []);
  assert.deepEqual(fp({ A: 'The screen says “I give up, it is my fault” and stops.' }, {}).errors, []);
  // an I outside the quote still needs a source
  assert.equal(fp({ A: 'I read "I give up" out loud.' }, {}).errors.length, 1);
});

test('first person: a quoted owner prompt can carry its own source', () => {
  const r = fp({ A: 'I typed "make the timer count down" and waited.' }, { A: [own('I typed "make the timer count down" and waited', { moment: 'm-own1' })] });
  assert.deepEqual(r.errors, []);
});

test('first person: the owner words in voice-changes cover an I', () => {
  const src = { file: 'voice-changes.json', quote: 'keep the I line' };
  assert.deepEqual(fp({ A: 'I kept the line.' }, { A: [own('I kept the line', src)] }).errors, []);
});

test('first person: a file that is not voice-changes is not an owner event', () => {
  const r = fp({ A: 'I ran 12 tests.' }, { A: [own('I ran 12 tests', { file: 'notes/run.log', quote: 'ok 12 tests' })] });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /not an owner event/);
});

test('first person: an approved claim with the owner words covers an I', () => {
  const c = { says: 'I felt nothing', basis: 'derived', how: 'owner said it', approved: true, words: 'say that I felt nothing', source: { moment: 'm-ag1' } };
  assert.deepEqual(fp({ A: 'I felt nothing.' }, { A: [c] }).errors, []);
  const unapproved = { ...c, approved: false };
  assert.equal(fp({ A: 'I felt nothing.' }, { A: [unapproved] }).errors.length, 1);
});

test('first person: with no moments.json a cited moment is not judged, and the existing warning stays', () => {
  const r = fp({ A: 'I asked.' }, { A: [own('I asked', { moment: 'm-own1' })] }, { moments: null });
  assert.deepEqual(r.errors, []);
  assert.match(r.warnings.join('\n'), /no moments.json/);
});

test('first person in a draft build: an I line with no owner event is a warning, every other claim error stays', () => {
  const r = fp({ A: 'I asked for a timer.' }, {}, { draft: true });
  assert.equal(r.errors.length, 0);
  assert.ok(r.warnings.some((w) => /^draft: A: .*first person.*"I"/.test(w)), r.warnings.join('\n'));
  const broken = fp({ A: 'I asked for a timer.' }, { A: [own('a timer', {})] }, { draft: true });
  assert.ok(broken.errors.some((e) => /no source|needs a moment/.test(e)), 'a broken claim is still an error in a draft');
});
