import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { parseCast, serializeCast } from '../lib/cast.mjs';
import { builtinMatchers, lineWidths, mask, recheck, redactCast, scanCast, termMatchers } from '../lib/redact.mjs';

const ESC = '\x1b';
const BEL = '\x07';
const START = Date.UTC(2026, 10, 2, 9, 0, 0) / 1000;
const THEME = '1e1e2e,cdd6f4,45475a,f38ba8,a6e3a1,f9e2af,89b4fa,f5c2e7,94e2d5,a6adc8,585b70,f37799,89d88b,ebd391,74a8fc,f2aede,6bd7ca,bac2de';
// Token-shaped strings are built at run time so no scanner mistakes the test for a leak.
const GH = 'gh' + 'p_' + 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4zAb7d';
const ME = { user: 'testuser', host: 'test-box.local', home: '/Users/testuser' };
const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs');

const castOf = (...events) => ({ header: { version: 3, term: { cols: 80, rows: 4 }, timestamp: START }, events });
const strip = (s) => s.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
const outText = (cast) => cast.events.filter((e) => e[1] === 'o').map((e) => e[2]).join('');
const matchers = (terms = '') => [...termMatchers(terms), ...builtinMatchers(ME)];

test('a token split across two events is drawn over in both, and the time is the first part\'s', () => {
  const cast = castOf([0.5, 'o', 'login\r\n'], [1.0, 'o', `export T=${GH.slice(0, 12)}`], [0.25, 'o', `${GH.slice(12)}\r\nok\r\n`]);
  const found = scanCast(cast, matchers());
  assert.equal(found.length, 1);
  assert.equal(found[0].kind, 'GitHub token');
  assert.equal(found[0].t, 1.5);
  const { cast: out, count } = redactCast(cast, matchers(), { theme: THEME });
  assert.equal(count, 1);
  const text = strip(outText(out));
  assert.doesNotMatch(text, /Ab3dEf/);
  assert.ok(!text.includes(GH.slice(0, 6)) && !text.includes(GH.slice(-6)));
  // the next line's first word may be covered too: a key that ends a line is read on into the next (a wrap)
  assert.match(text, new RegExp(`export T=█{${GH.length}}\r\n`));
  assert.deepEqual(out.events.map((e) => e[0]), [0.5, 1.0, 0.25], 'timing is kept');
  assert.equal(strip(out.events[1][2]).length, strip(cast.events[1][2]).length, 'each event keeps its own share');
});

test('a token with colour codes inside it is found and drawn over, and the colours after it are kept', () => {
  const cast = castOf([0.1, 'o', `key ${ESC}[31m${GH.slice(0, 5)}${ESC}[1;32m${GH.slice(5, 20)}${ESC}[0m${GH.slice(20)} end${ESC}[33m!${ESC}[0m\r\n`]);
  assert.equal(scanCast(cast, matchers()).length, 1);
  const { cast: out } = redactCast(cast, matchers(), { theme: THEME });
  const s = out.events[0][2];
  assert.equal(strip(s), `key ${'█'.repeat(GH.length)} end!\r\n`);
  assert.ok(s.includes(`${ESC}[33m!`), 'later colours untouched');
});

test('the user name, the host name and the home path are found with their kind', () => {
  const cast = castOf(
    [0.1, 'o', `${ME.user}@test-box ~ % ls\r\n`],
    [0.1, 'o', `ssh me@${ME.host}\r\n`],
    [0.1, 'o', `open ${ME.home}/Desktop/web/a.txt\r\n`],
    // a word that only contains the name is not the name
    [0.1, 'o', `xtestuserx is fine\r\n`],
  );
  const kinds = scanCast(cast, matchers()).map((f) => f.kind);
  assert.deepEqual(kinds, ['user name', 'host name', 'host name', 'home path']);
  const { cast: out } = redactCast(cast, matchers(), { theme: THEME });
  const text = strip(outText(out));
  assert.doesNotMatch(text, /testuser@|test-box|\/Users\/testuser/);
  assert.match(text, /████████@████████ ~ % ls/);
  assert.match(text, /open ███████████████\/Desktop\/web\/a\.txt/);
  assert.match(text, /xtestuserx is fine/);
});

test('terms from a file match any case, through codes, and with a space, dash or underscore between words', () => {
  const ms = termMatchers('# private words\n\nSecret Project\n');
  const cast = castOf([0.1, 'o', `a secret_project, b SECRET-${ESC}[2mPROJECT${ESC}[0m, c secretproject\r\n`]);
  assert.equal(scanCast(cast, ms).length, 3);
  assert.ok(scanCast(cast, ms).every((f) => f.kind === 'term'));
});

test('the built-in token shapes are found, and only the value after token=, key= or Authorization:', () => {
  const hex = 'a'.repeat(8) + '0123456789abcdef0123';
  const b64 = 'QWxhZGRpbjpvcGVuIHNlc2FtZQ' + '==';
  const lines = [
    'gh' + 'o_' + 'x'.repeat(36),
    'github' + '_pat_' + '11ABCDEFG0' + 'y'.repeat(40),
    'gl' + 'pat-' + 'z'.repeat(20),
    's' + 'k-' + 'proj-' + 'q'.repeat(30),
    'xo' + 'xb-' + '1234567890-abcdefghij',
    'AK' + 'IA' + 'ABCDEFGHIJKLMNOP',
    'epidemic' + '_live_' + 'w'.repeat(24),
    `curl "x?access_token=${hex}"`,
    `API_KEY=${b64}`,
    `Authorization: Bearer ${'v'.repeat(24)}`,
  ];
  const cast = castOf(...lines.map((l) => [0.1, 'o', `${l}\r\n`]));
  const found = scanCast(cast, builtinMatchers({}));
  assert.equal(found.length, lines.length, found.map((f) => f.kind).join(', '));
  const { cast: out } = redactCast(cast, builtinMatchers({}), { theme: THEME });
  const text = strip(outText(out));
  assert.match(text, /access_token=█{28}"/);
  assert.match(text, /API_KEY=█{28}\r/);
  assert.match(text, /Authorization: Bearer █{24}\r/);
  // words that only look a bit like a key stay
  const plain = castOf([0.1, 'o', 'task-runner monkey=1 skip-me AKIA\r\n']);
  assert.deepEqual(scanCast(plain, builtinMatchers({})), []);
});

test('terminal title and folder sequences are dropped, other codes stay', () => {
  const cast = castOf(
    [0.1, 'o', `${ESC}]2;${ME.user}@test-box:~/x${BEL}$ ls\r\n`],
    [0.1, 'o', `${ESC}]7;file://test-box/Users/x`],
    [0.1, 'o', `/y${BEL}${ESC}[32mok${ESC}[0m\r\n`],
  );
  const { cast: out } = redactCast(cast, matchers(), { theme: THEME });
  assert.deepEqual(out.events.map((e) => e[2]), ['$ ls\r\n', '', `${ESC}[32mok${ESC}[0m\r\n`]);
});

test('the rendered width of every line is the same before and after, wide characters too', () => {
  const ms = [...termMatchers('秘密\n'), ...builtinMatchers(ME)];
  const cast = castOf(
    [0.1, 'o', `${ESC}[1mhome${ESC}[0m ${ME.home}/a\r\n`],
    [0.1, 'o', `the 秘密 plan, ${GH.slice(0, 9)}`],
    [0.1, 'o', `${GH.slice(9)} done\r\n${ESC}[44m user ${ME.user} ${ESC}[0m\r\n`],
  );
  const { cast: out } = redactCast(cast, ms, { theme: THEME });
  assert.deepEqual(lineWidths(outText(out)), lineWidths(outText(cast)));
  assert.match(strip(outText(out)), /the ████ plan/);
});

test('the patch takes the cell\'s own background colour, and falls back to a plain block', () => {
  const ms = termMatchers('hidden\n');
  // on a blue background (palette 4): the block is drawn in that blue, then the old colours come back
  let s = redactCast(castOf([0.1, 'o', `${ESC}[1;37;44mx hidden y${ESC}[0m`]), ms, { theme: THEME }).cast.events[0][2];
  assert.ok(s.includes(`${ESC}[0;34;44m██████${ESC}[0;1;37;44m y`), JSON.stringify(s));
  // a 256-colour and a true-colour background
  s = redactCast(castOf([0.1, 'o', `${ESC}[48;5;236mhidden`]), ms, { theme: THEME }).cast.events[0][2];
  assert.ok(s.includes(`${ESC}[0;38;5;236;48;5;236m██████`), JSON.stringify(s));
  s = redactCast(castOf([0.1, 'o', `${ESC}[48;2;10;20;30mhidden`]), ms, { theme: THEME }).cast.events[0][2];
  assert.ok(s.includes(`${ESC}[0;38;2;10;20;30;48;2;10;20;30m██████`), JSON.stringify(s));
  // the default background: the theme's background colour
  s = redactCast(castOf([0.1, 'o', 'hidden']), ms, { theme: THEME }).cast.events[0][2];
  assert.ok(s.startsWith(`${ESC}[0;38;2;30;30;46m██████${ESC}[0m`), JSON.stringify(s));
  // reverse video: the cell shows the foreground colour behind the text
  s = redactCast(castOf([0.1, 'o', `${ESC}[7;35mhidden`]), ms, { theme: THEME }).cast.events[0][2];
  assert.ok(s.includes(`${ESC}[0;35;45m██████${ESC}[0;7;35m`), JSON.stringify(s));
  // a named theme gives no colour for the default background: a plain solid block
  s = redactCast(castOf([0.1, 'o', 'hidden']), ms, { theme: 'dracula' }).cast.events[0][2];
  assert.ok(s.startsWith(`${ESC}[0m██████${ESC}[0m`), JSON.stringify(s));
});

test('input and marker events and the header title are cleaned too, and the header env is dropped', () => {
  const cast = { header: { version: 3, term: { cols: 80, rows: 4 }, timestamp: START, title: `${ME.user} demo`, env: { SHELL: '/bin/zsh' } },
    events: [[0.1, 'i', `echo ${GH}\r`], [0.1, 'm', `at ${ME.home}`], [0.1, 'o', 'x\r\n']] };
  const found = scanCast(cast, matchers());
  assert.deepEqual(found.map((f) => f.where), ['title', 'input', 'marker']);
  const { cast: out } = redactCast(cast, matchers(), { theme: THEME });
  assert.equal(out.header.env, undefined);
  assert.doesNotMatch(JSON.stringify(out), /testuser|Ab3dEf/);
  assert.deepEqual(recheck(out, matchers()), []);
});

test('the re-check reads the plain text on its own and names what is left, masked', () => {
  const left = recheck(castOf([0.1, 'o', `${ESC}[31m${GH.slice(0, 4)}${ESC}[0m${GH.slice(4)}\r\n`]), matchers());
  assert.equal(left.length, 1);
  assert.equal(left[0], mask(GH));
  assert.ok(!left[0].includes(GH.slice(6)), 'masked');
  assert.match(mask(GH), /^ghp_\*+ \(40 chars\)$/);
  assert.match(mask('testuser'), /^te\*{6} \(8 chars\)$/);
});

// The command

const run = (args, opts = {}) => spawnSync(process.execPath, [yt, 'cast', ...args], { encoding: 'utf8', cwd: opts.cwd, env: { ...process.env, YT_PROJECT: opts.project ?? '', ...opts.env } });
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const leaky = () => serializeCast(castOf([0.5, 'o', `${ESC}]0;title${BEL}export T=${GH.slice(0, 10)}`], [0.5, 'o', `${GH.slice(10)}\r\n`], [1, 'o', 'echo "secret plan"\r\n']));

test('yt cast redact writes <name>.redacted.cast beside the input, leaves the input untouched and re-checks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-redact-'));
  const input = path.join(dir, 'a.cast');
  fs.writeFileSync(input, leaky());
  fs.writeFileSync(path.join(dir, 'words.txt'), 'secret plan\n');
  const before = sha(input);
  const r = run(['redact', input, '--terms', path.join(dir, 'words.txt')], { cwd: dir });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(sha(input), before, 'input untouched');
  const out = path.join(dir, 'a.redacted.cast');
  assert.ok(fs.existsSync(out));
  const text = fs.readFileSync(out, 'utf8');
  assert.doesNotMatch(text, /Ab3dEf|secret plan|title/);
  assert.match(r.stdout, /2 drawn over/);
  assert.doesNotMatch(r.stdout, /STILL VISIBLE/);
  parseCast(text);
  // -o picks the file, but never the input itself
  const o = path.join(dir, 'clean.cast');
  assert.equal(run(['redact', input, '-o', o], { cwd: dir }).status, 0);
  assert.ok(fs.existsSync(o));
  const same = run(['redact', input, '-o', input], { cwd: dir });
  assert.equal(same.status, 1);
  assert.match(same.stderr, /never written over/);
  assert.equal(sha(input), before);
});

test('yt cast redact --check reports time, masked preview and kind, writes nothing, and exits 1 on a find', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-check-'));
  const input = path.join(dir, 'a.cast');
  fs.writeFileSync(input, leaky());
  const r = run(['redact', input, '--check'], { cwd: dir });
  assert.equal(r.status, 1, r.stderr);
  // the preview may run into the next line's first word (see the split-event test)
  assert.match(r.stdout, /0\.5 s .*ghp_\*+ \(\d+ chars\).*GitHub token/);
  assert.doesNotMatch(r.stdout, /Ab3dEf/);
  assert.match(r.stdout, /1 found/);
  assert.deepEqual(fs.readdirSync(dir), ['a.cast'], 'check writes nothing');
  const clean = path.join(dir, 'b.cast');
  fs.writeFileSync(clean, serializeCast(castOf([0.5, 'o', 'hello\r\n'])));
  const ok = run(['redact', clean, '--check'], { cwd: dir });
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout, /0 found/);
});

test('in a video folder the default terms file is read, and the redacted cast goes to the output folder, not casts/', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-video-'));
  const outDir = path.join(root, 'out');
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: outDir } }));
  fs.writeFileSync(path.join(root, 'redact-terms.txt'), 'secret plan\n');
  fs.mkdirSync(path.join(root, 'casts'));
  const input = path.join(root, 'casts', 'a.cast');
  fs.writeFileSync(input, leaky());
  const r = run(['redact', input], { cwd: root, project: root });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const out = path.join(outDir, 'casts', 'a.redacted.cast');
  assert.ok(fs.existsSync(out), r.stdout);
  assert.match(r.stdout, /raw folder/);
  assert.deepEqual(fs.readdirSync(path.join(root, 'casts')), ['a.cast']);
  assert.doesNotMatch(fs.readFileSync(out, 'utf8'), /secret plan/);
  const raw = run(['redact', input, '-o', path.join(root, 'casts', 'b.cast')], { cwd: root, project: root });
  assert.equal(raw.status, 1);
  assert.match(raw.stderr, /raw folder/);
});

test('yt cast video refuses a cast with private text unless --allow-unredacted', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-gate-'));
  const input = path.join(dir, 'a.cast');
  // long enough that the render plan stops it right after the gate, so no render starts
  fs.writeFileSync(input, serializeCast(castOf([1, 'o', `export T=${GH}\r\n`], [2418, 'o', 'x'])));
  const r = run(['video', input], { cwd: dir });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /1 private match.*GitHub token.*yt cast redact/s);
  assert.doesNotMatch(r.stderr, /Ab3dEf/);
  const allowed = run(['video', input, '--allow-unredacted'], { cwd: dir });
  assert.equal(allowed.status, 2, allowed.stderr);
  assert.match(allowed.stderr, /40:19 long/);
});

test('a new video folder keeps its redact-terms.txt out of git: the terms are the private words', () => {
  const ignore = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'templates', 'project', 'gitignore'), 'utf8');
  assert.ok(ignore.split('\n').includes('redact-terms.txt'));
});
