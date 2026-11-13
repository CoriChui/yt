// Leak cases from the review of yt cast redact: wrapped lines, backspace corrections, big casts, terms the
// gate ignored, the input written over through another spelling of its path, and missing secret shapes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { serializeCast } from '../lib/cast.mjs';
import { builtinMatchers, lineWidths, mask, recheck, redactCast, scanCast, termMatchers } from '../lib/redact.mjs';

const ESC = '\x1b';
const BEL = '\x07';
const ST = `${ESC}\\`;
const THEME = '1e1e2e,cdd6f4,45475a,f38ba8,a6e3a1,f9e2af,89b4fa,f5c2e7,94e2d5,a6adc8,585b70,f37799,89d88b,ebd391,74a8fc,f2aede,6bd7ca,bac2de';
const GH = 'gh' + 'p_' + 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4zAb7d';
const ME = { user: 'testuser', host: 'test-box.local', home: '/Users/testuser' };
const B64 = 'QWIzZEVmNmhJajlrTG0ybk9wNXFSczh0VXYxd1h5NHpBYjdk';
const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs');

const castOf = (...events) => ({ header: { version: 3, term: { cols: 80, rows: 24 }, timestamp: 1.7e9 }, events });
const strip = (s) => s.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
const outText = (cast) => cast.events.filter((e) => e[1] === 'o').map((e) => e[2]).join('');
const all = (terms = '') => [...termMatchers(terms), ...builtinMatchers(ME)];
const redacted = (cast, ms = all()) => strip(outText(redactCast(cast, ms, { theme: THEME }).cast));

// 1. Hard-wrapped text and backspace corrections

test('a 108-character key hard-wrapped at 80 columns is found and drawn over on both lines', () => {
  const key = 's' + 'k-' + 'ant-api03-' + 'A'.repeat(60) + 'Z'.repeat(35);
  assert.equal(key.length, 108);
  const cast = castOf([0.1, 'o', `${key.slice(0, 80)}\r\n  ${key.slice(80)}\r\nok\r\n`]);
  assert.equal(scanCast(cast, all()).length, 1);
  const text = redacted(cast);
  assert.doesNotMatch(text, /AAAA|ZZZZ|ant-api/);
  // "ok" on the next line goes too: the cover reads on into the next line rather than risk a readable tail
  assert.equal(text, `${'█'.repeat(80)}\r\n  ${'█'.repeat(28)}\r\n██\r\n`);
  const left = recheck(castOf([0.1, 'o', `${key.slice(0, 80)}\r\n  ${key.slice(80)}\r\n`]), all());
  // the re-check joins every line break, so it may read on into the next word: at least the whole key
  assert.ok(left.some((l) => Number(/\((\d+) chars\)$/.exec(l)[1]) >= 108), `the re-check sees it whole too: ${left}`);
});

test('a home path wrapped across two lines, and a token inside a box border, keep their borders and widths', () => {
  const cast = castOf(
    [0.1, 'o', `open /Users/test\r\nuser/Desktop/a.txt\r\n`],
    [0.1, 'o', `│ key: ${GH.slice(0, 20)}   │\r\n│ ${GH.slice(20)}  │\r\n`],
  );
  const found = scanCast(cast, all());
  assert.deepEqual(found.map((f) => f.kind), ['home path', 'GitHub token']);
  const { cast: out } = redactCast(cast, all(), { theme: THEME });
  const text = strip(outText(out));
  assert.match(text, /^open ███████████\r\n████\/Desktop\/a\.txt\r\n/);
  assert.match(text, /│ key: █{20}   │\r\n│ █{20}  │/);
  assert.deepEqual(lineWidths(outText(out)), lineWidths(outText(cast)));
  assert.deepEqual(recheck(out, all()), [], 'nothing left for the re-check');
});

test('a wrap with colour codes around the break is still one match', () => {
  const cast = castOf([0.1, 'o', `${ESC}[36m  ${GH.slice(0, 30)}${ESC}[0m\r\n${ESC}[2K${ESC}[36m  ${GH.slice(30)}${ESC}[0m\r\n`]);
  assert.equal(scanCast(cast, all()).length, 1);
  const text = redacted(cast);
  assert.equal(text, `  ${'█'.repeat(30)}\r\n  ${'█'.repeat(10)}\r\n`);
});

test('a backspace correction in the middle of a token is read the way the screen shows it', () => {
  const cast = castOf([0.1, 'o', `${GH.slice(0, 10)}X\b`], [0.1, 'o', `${GH.slice(10)}\r\n`]);
  assert.equal(scanCast(cast, all()).length, 1);
  assert.ok(recheck(cast, all()).length >= 1, 'the re-check applies backspaces too');
  const { cast: out } = redactCast(cast, all(), { theme: THEME });
  assert.doesNotMatch(strip(outText(out)), /Ab3dEf|wXy4z/);
  assert.deepEqual(recheck(out, all()), []);
});

// 2. Bounded memory

test('a 60 MB cast is checked and redacted with a 512 MB heap, and a token near the end is found', { timeout: 240000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-big-'));
  const input = path.join(dir, 'big.cast');
  const fd = fs.openSync(input, 'w');
  fs.writeSync(fd, JSON.stringify({ version: 3, term: { cols: 120, rows: 40 }, timestamp: 1.7e9 }) + '\n');
  const line = JSON.stringify([0.001, 'o', `${ESC}[32mlorem${ESC}[0m ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor ${'x'.repeat(40)}\r\n`]) + '\n';
  const batch = line.repeat(10000);
  let size = 0;
  while (size < 60e6) {
    fs.writeSync(fd, batch);
    size += batch.length;
  }
  fs.writeSync(fd, JSON.stringify([0.5, 'o', `export T=${GH.slice(0, 12)}`]) + '\n' + JSON.stringify([0.5, 'o', `${GH.slice(12)}\r\n`]) + '\n');
  fs.writeSync(fd, line.repeat(50));
  fs.closeSync(fd);
  const env = { ...process.env, YT_PROJECT: '', NODE_OPTIONS: '--max-old-space-size=512' };
  const check = spawnSync(process.execPath, [yt, 'cast', 'redact', input, '--check'], { encoding: 'utf8', cwd: dir, env, maxBuffer: 1 << 24 });
  assert.equal(check.status, 1, check.stderr.slice(-2000));
  assert.match(check.stdout, /GitHub token/);
  assert.match(check.stdout, /1 found/);
  const red = spawnSync(process.execPath, [yt, 'cast', 'redact', input], { encoding: 'utf8', cwd: dir, env, maxBuffer: 1 << 24 });
  assert.equal(red.status, 0, red.stderr.slice(-2000) + red.stdout.slice(-2000));
  const out = path.join(dir, 'big.redacted.cast');
  const fdo = fs.openSync(out, 'r');
  const st = fs.fstatSync(fdo);
  const tail = Buffer.alloc(20000);
  fs.readSync(fdo, tail, 0, tail.length, st.size - tail.length);
  fs.closeSync(fdo);
  assert.ok(!tail.toString('utf8').includes(GH.slice(-8)) && !tail.toString('utf8').includes(GH.slice(0, 8)));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('small windows: every token is found once and drawn over, wherever the window seams fall', () => {
  // 300 tokens, some wrapped, each cut into events at odd places with colour codes, read in 16k windows
  let text = '';
  for (let k = 0; k < 300; k++) {
    const pad = 'lorem ipsum '.repeat(10 + (k * 7) % 23);
    const tok = GH.slice(0, -3) + String(k).padStart(3, '0');
    text += k % 5 === 0 ? `${pad}\r\nkey ${tok.slice(0, 17)}\r\n  ${tok.slice(17)}\r\n` : `${pad}${ESC}[3${k % 8}m${tok.slice(0, 9)}${ESC}[0m${tok.slice(9)} done\r\n`;
  }
  const events = [];
  for (let at = 0, k = 0; at < text.length; k++) {
    const n = 97 + (k * 131) % 389;
    events.push([0.01, 'o', text.slice(at, at + n)]);
    at += n;
  }
  const cast = castOf(...events);
  const found = scanCast(cast, all(), { window: 1 << 14 });
  assert.equal(found.length, 300);
  assert.deepEqual(found.map((f) => f.kind), Array(300).fill('GitHub token'));
  const { cast: out, count } = redactCast(cast, all(), { theme: THEME, window: 1 << 14 });
  assert.equal(count, 300);
  assert.doesNotMatch(strip(outText(out)), /Ab3dEf|wXy4z/);
  assert.deepEqual(lineWidths(outText(out)), lineWidths(outText(cast)));
  assert.deepEqual(recheck(out, all(), { window: 1 << 14 }), []);
  // the re-check lists distinct masked texts (these tokens mask alike); its joined view may read on past a wrapped one
  const left = recheck(cast, all(), { window: 1 << 14 });
  assert.ok(left.includes(mask(GH)) && left.every((l) => l.startsWith('ghp_')), `the re-check reads the original in small windows too: ${left}`);
});

// 3. The gate reads the same terms

const run = (args, opts = {}) => spawnSync(process.execPath, [yt, 'cast', ...args], { encoding: 'utf8', cwd: opts.cwd, env: { ...process.env, YT_PROJECT: opts.project ?? '' } });
const LONG = [2418, 'o', 'x']; // the render plan stops a render right after the gate

test('yt cast video takes --terms like redact, and a redacted copy carries the terms files it used', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-terms-'));
  const words = path.join(dir, 'words.txt');
  fs.writeFileSync(words, 'secret plan\n');
  const input = path.join(dir, 'a.cast');
  fs.writeFileSync(input, serializeCast(castOf([1, 'o', 'echo secret plan\r\n'], LONG)));
  assert.equal(run(['redact', input, '--check', '--terms', words], { cwd: dir }).status, 1);
  const gate = run(['video', input, '--terms', words], { cwd: dir });
  assert.equal(gate.status, 1, gate.stderr);
  assert.match(gate.stderr, /1 private match.*term/s);
  assert.equal(run(['video', input], { cwd: dir }).status, 2, 'without the terms only the render plan stops it');
  // the copy names its terms files, never the words
  assert.equal(run(['redact', input, '--terms', words], { cwd: dir }).status, 0);
  const side = path.join(dir, 'a.redacted.cast.terms.json');
  const sideText = fs.readFileSync(side, 'utf8');
  assert.doesNotMatch(sideText, /secret plan/);
  assert.deepEqual(JSON.parse(sideText).termFiles, [fs.realpathSync(words)]);
  // a copy that still shows a word from those files is refused with no --terms given
  const copy = path.join(dir, 'a.redacted.cast');
  fs.appendFileSync(copy, JSON.stringify([0.1, 'o', 'and the secret plan again\r\n']) + '\n');
  const again = run(['video', copy], { cwd: dir });
  assert.equal(again.status, 1, again.stderr);
  assert.match(again.stderr, /private match/);
});

// 4. The input is never written over

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

test('an -o that is the input under another case or through a symlink is refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-same-'));
  const input = path.join(dir, 'a.cast');
  fs.writeFileSync(input, serializeCast(castOf([1, 'o', `export T=${GH}\r\n`])));
  const before = sha(input);
  const link = path.join(dir, 'link.cast');
  fs.symlinkSync(input, link);
  const r = run(['redact', input, '-o', link], { cwd: dir });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /never written over/);
  const upper = path.join(dir, 'A.CAST');
  if (fs.existsSync(upper)) {
    // a case-insensitive disk, the macOS default
    const c = run(['redact', input, '-o', upper], { cwd: dir });
    assert.equal(c.status, 1, c.stdout);
    assert.match(c.stderr, /never written over/);
  }
  assert.equal(sha(input), before);
});

// 5. Secret shapes

test('more secret shapes: quoted Authorization, short Basic, JWT, quoted and colon token, api keys, passwords, percent-encoding', () => {
  const jwt = 'eyJ' + 'hbGciOiJIUzI1NiJ9' + '.eyJ' + 'zdWIiOiIxMjM0NTY3ODkwIn0' + '.' + 'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
  const cases = [
    [`{"Authorization": "Bearer ${B64}"}`, B64],
    [`{"authorization":"Basic ${B64.slice(0, 20)}"}`, B64.slice(0, 20)],
    ['Authorization: Basic dXNlcjpw', 'dXNlcjpw'],
    [`id=${jwt} ok`, jwt],
    [`{"token": "${B64}"}`, B64],
    [`token: ${B64}`, B64],
    [`api_key=${B64}`, B64],
    [`{"apiKey": "${B64}"}`, B64],
    ['password=hunter2x', 'hunter2x'],
    ['DB_PASSWORD: correct-horse', 'correct-horse'],
    [`secret=${B64.slice(0, 10)}`, B64.slice(0, 10)],
    [`GET /v1?token=abc%2Bdef%2F${B64.slice(0, 20)}&x=1`, `abc%2Bdef%2F${B64.slice(0, 20)}`],
  ];
  for (const [line, value] of cases) {
    const cast = castOf([0.1, 'o', `${line}\r\n`]);
    const found = scanCast(cast, builtinMatchers({}));
    assert.equal(found.length, 1, `${line}: ${found.map((f) => f.kind).join(', ')}`);
    const text = redacted(cast, builtinMatchers({}));
    assert.ok(!text.includes(value), `${line} -> ${text}`);
    assert.ok(text.includes('█'.repeat(value.length)), `${line}: only the value, whole`);
  }
  // names that only look like one stay readable
  for (const fine of ['max_tokens: 4096', 'tokens: abcdefghijklmnopqrstuvwxyz', 'Authorization: required', 'password: ', 'keyboard=on']) {
    assert.deepEqual(scanCast(castOf([0.1, 'o', `${fine}\r\n`]), builtinMatchers({})), [], fine);
  }
});

// 6. Smaller fixes

test('in the copy, link targets are blanked with the link text kept, and clipboard, iTerm2 and 3008 sequences are dropped', () => {
  const cast = castOf(
    [0.1, 'o', `${ESC}]8;id=1;https://x.io/?token=${GH}${ST}click here${ESC}]8;;${ST}\r\n`],
    [0.1, 'o', `${ESC}]52;c;${B64}${BEL}${ESC}]1337;SetUserVar=who=dGVzdHVzZXI=${BEL}${ESC}]3008;start=1;cwd=/Users/testuser${ST}ok\r\n`],
  );
  const { cast: out } = redactCast(cast, all(), { theme: THEME });
  const raw = outText(out);
  assert.ok(!raw.includes(GH) && !raw.includes(B64) && !raw.includes('dGVzdHVzZXI') && !raw.includes('testuser'), JSON.stringify(raw));
  assert.equal(strip(raw), 'click here\r\nok\r\n');
  assert.ok(raw.includes(`${ESC}]8;;`), 'still a link, with no target');
});

test('every text field of the header is checked and covered, tags and the terminal type too', () => {
  const cast = { header: { version: 3, term: { cols: 80, rows: 24, type: `xterm-${GH}` }, timestamp: 1.7e9, tags: ['demo', `x ${GH}`] }, events: [[0.1, 'o', 'hi\r\n']] };
  assert.equal(scanCast(cast, all()).length, 2);
  const { cast: out, count } = redactCast(cast, all(), { theme: THEME });
  assert.equal(count, 2);
  assert.doesNotMatch(JSON.stringify(out.header), /Ab3dEf/);
  assert.equal(out.header.term.cols, 80);
  assert.equal(out.header.tags[0], 'demo');
});

test('an 8-bit CSI (U+009B) inside a token is read as the escape it is', () => {
  const cast = castOf([0.1, 'o', `${GH.slice(0, 10)}\u009b31m${GH.slice(10)}\r\n`]);
  assert.equal(scanCast(cast, all()).length, 1);
  const raw = outText(redactCast(cast, all(), { theme: THEME }).cast);
  assert.ok(!raw.includes(GH.slice(0, 8)) && !raw.includes(GH.slice(-8)), JSON.stringify(raw));
  assert.ok(raw.includes('\u009b31m'), 'the escape stays');
});

test('the user name next to a dash or underscore is covered, and a no-break space counts as a space in a term', () => {
  const cast = castOf([0.1, 'o', 'testuser-dev and my_testuser\r\n'], [0.1, 'o', 'the secret\u00a0project\r\n']);
  const text = redacted(cast, all('secret project\n'));
  assert.equal(text, '████████-dev and my_████████\r\nthe ██████\u00a0███████\r\n');
});

test('yt cast redact warns when the video\'s redact-terms.txt is not ignored by git', { skip: spawnSync('which', ['git']).status !== 0 ? 'no git' : false }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-git-'));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: path.join(root, 'out') } }));
  fs.writeFileSync(path.join(root, 'redact-terms.txt'), 'secret plan\n');
  fs.mkdirSync(path.join(root, 'casts'));
  const input = path.join(root, 'casts', 'a.cast');
  fs.writeFileSync(input, serializeCast(castOf([1, 'o', 'hello\r\n'])));
  assert.equal(spawnSync('git', ['init', '-q', root]).status, 0);
  const warned = run(['redact', input, '--check'], { cwd: root, project: root });
  assert.match(warned.stderr, /redact-terms\.txt is not ignored by git/);
  fs.writeFileSync(path.join(root, '.gitignore'), 'redact-terms.txt\n');
  const quiet = run(['redact', input, '--check'], { cwd: root, project: root });
  assert.doesNotMatch(quiet.stderr, /not ignored/);
});
