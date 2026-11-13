// Second review of yt cast redact: the copy's own blocks must not look like a password, narrow wraps must not
// leave a readable key tail, ordinary config names and prose stay readable, and the terms sidecar keeps no
// home path.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { serializeCast } from '../lib/cast.mjs';
import { builtinMatchers, lineWidths, recheck, redactCast, scanCast, termMatchers } from '../lib/redact.mjs';

const ESC = '\x1b';
const THEME = '1e1e2e,cdd6f4,45475a,f38ba8,a6e3a1,f9e2af,89b4fa,f5c2e7,94e2d5,a6adc8,585b70,f37799,89d88b,ebd391,74a8fc,f2aede,6bd7ca,bac2de';
const ME = { user: 'testuser', host: 'test-box.local', home: '/Users/testuser' };
const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs');
const castOf = (...events) => ({ header: { version: 3, term: { cols: 80, rows: 24 }, timestamp: 1.7e9 }, events });
const strip = (s) => s.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
const outText = (cast) => cast.events.filter((e) => e[1] === 'o').map((e) => e[2]).join('');
const all = () => [...termMatchers('secret project\n'), ...builtinMatchers(ME)];
const redacted = (cast) => redactCast(cast, all(), { theme: THEME }).cast;
const chunks = (s, n) => s.match(new RegExp(`.{1,${n}}`, 'g'));
const run = (args, opts = {}) => spawnSync(process.execPath, [yt, 'cast', ...args], { encoding: 'utf8', cwd: opts.cwd, env: { ...process.env, YT_PROJECT: opts.project ?? '' } });

// 1. The copy's blocks are not a password

test('a redacted password passes its own re-check, --check and the gate', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-pw-'));
  const input = path.join(dir, 'pw.cast');
  fs.writeFileSync(input, serializeCast(castOf(
    [1, 'o', `password=${ESC}[33mhunter2Secret${ESC}[0m done\r\n`],
    [1, 'o', `DB_PASSWORD: "${ESC}[41;97mS3cr3t!x${ESC}[0m"\r\n`],
    [2418, 'o', 'x'],
  )));
  const red = run(['redact', input], { cwd: dir });
  assert.equal(red.status, 0, red.stdout + red.stderr);
  assert.doesNotMatch(red.stdout, /STILL VISIBLE/);
  assert.match(red.stdout, /2 drawn over/);
  const copy = path.join(dir, 'pw.redacted.cast');
  const text = fs.readFileSync(copy, 'utf8');
  assert.ok(!text.includes('hunter2Secret') && !text.includes('S3cr3t!x'));
  const check = run(['redact', copy, '--check'], { cwd: dir });
  assert.equal(check.status, 0, check.stdout);
  assert.match(check.stdout, /0 found/);
  const gate = run(['video', copy], { cwd: dir });
  assert.equal(gate.status, 2, gate.stderr);
  assert.match(gate.stderr, /long; render a stretch/, 'only the render plan stops it');
});

test('no rule matches the blocks the copy draws', () => {
  const blocks = '█'.repeat(24);
  for (const line of [`password=${blocks}`, `secret: ${blocks}`, `token=${blocks}`, `Authorization: Bearer ${blocks}`, `API_KEY="${blocks}"`]) {
    assert.deepEqual(scanCast(castOf([0.1, 'o', `${line}\r\n`]), all()), [], line);
  }
});

// 2. Narrow wraps: the cover goes on while the next line goes on

const KEY = 's' + 'k-' + 'ant-api03-' + 'A'.repeat(30) + 'B'.repeat(30) + 'C'.repeat(35);
const JWT = 'eyJ' + 'hbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9' + '.eyJ' + 'zdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ' + '.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
const leftOf = (text, bits) => bits.filter((b) => text.includes(b));

for (const [name, lines, bits] of [
  ['a key wrapped at 40 columns', chunks(KEY, 40), ['AAAAAAAA', 'BBBBBBBB', 'CCCCCCCC']],
  ['a key wrapped at 40 columns with a 2-space indent', chunks(KEY, 38).map((l) => `  ${l}`), ['AAAAAAAA', 'BBBBBBBB', 'CCCCCCCC']],
  ['KEY= wrapped at 40 columns', chunks(`SERVICE_API_KEY=${KEY}`, 40), ['AAAAAAAA', 'BBBBBBBB', 'CCCCCCCC']],
  ['a JWT wrapped at 60 columns', chunks(`token: ${JWT}`, 60), ['SflKxwRJ', 'dQssw5c', 'IkpvaG4g', 'IkpXVCJ9']],
  ['a JWT wrapped at 40 columns', chunks(JWT, 40), ['SflKxwRJ', 'dQssw5c', 'IkpvaG4g', 'IkpXVCJ9']],
]) {
  test(`${name}: every line of it is covered, and the prompt after it stays`, () => {
    const s = `${lines.join('\r\n')}\r\n$ ls -la\r\n`;
    // split into events at odd places too
    const cast = castOf([0.1, 'o', s.slice(0, 33)], [0.1, 'o', s.slice(33, 101)], [0.1, 'o', s.slice(101)]);
    assert.equal(scanCast(cast, all()).length, 1);
    const out = redacted(cast);
    const text = strip(outText(out));
    assert.deepEqual(leftOf(text, bits), [], text);
    assert.match(text, /\r\n\$ ls -la\r\n$/);
    assert.deepEqual(lineWidths(outText(out)), lineWidths(outText(cast)));
    assert.deepEqual(recheck(out, all()), []);
  });
}

test('a wrap stops at a line that is a whole token of its own, so two tokens stay two finds', () => {
  const a = 'gh' + 'p_' + 'A'.repeat(36);
  const b = 'gh' + 'o_' + 'B'.repeat(36);
  assert.equal(scanCast(castOf([0.1, 'o', `${a}\r\n${b}\r\n`]), all()).length, 2);
});

// 3. Config names and prose stay readable

test('ordinary config names, prose and a login prompt are not hidden', () => {
  const lines = [
    'Primary key: customer_order_identifier',
    '  "key": "editor.formatOnSave",',
    'i18n key: common.buttons.submitOrder',
    'monkey: abcdefghijklmnopqrstuvwxyz0123',
    `${'x'}@test-box's password: `,
    'Welcome to Ubuntu 24.04 LTS',
    'Password: required for this account',
    'The token: is passed in the header, see the docs.',
    'Authorization: required, see the auth middleware docs',
  ];
  const text = strip(outText(redacted(castOf([0.1, 'o', `${lines.join('\r\n')}\r\n`]))));
  for (const keep of ['customer_order_identifier', 'editor.formatOnSave', 'common.buttons.submitOrder', 'abcdefghijklmnopqrstuvwxyz0123', 'Welcome', 'required for', 'is passed', 'see the auth']) {
    assert.ok(text.includes(keep), `${keep} hidden:\n${text}`);
  }
  assert.ok(!text.includes('test-box'), 'the host in the prompt is still covered');
});

test('real values after key, token and password are still covered', () => {
  const cases = [
    ['api key: 7f3a9c2e1b4d6f8a0c5e7b9d', '7f3a9c2e1b4d6f8a0c5e7b9d'],
    ['"key": "QWxhZGRpbjpvcGVuIHNlc2FtZQ=="', 'QWxhZGRpbjpvcGVuIHNlc2FtZQ=='],
    ['Password: hunter2', 'hunter2'],
    ['password: letmeinplease', 'letmeinplease'],
    ['DB_PASSWORD: correct-horse', 'correct-horse'],
  ];
  for (const [line, value] of cases) {
    const text = strip(outText(redacted(castOf([0.1, 'o', `${line}\r\n`]))));
    assert.ok(!text.includes(value), `${line} -> ${text}`);
  }
});

// 4. The sidecar, a missing terms file, and one line per leftover

test('the sidecar names terms files relative to the video folder, and a missing one makes the gate refuse', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-side-'));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: path.join(root, 'out') } }));
  fs.writeFileSync(path.join(root, 'redact-terms.txt'), 'secret plan\n');
  fs.mkdirSync(path.join(root, 'words'));
  fs.writeFileSync(path.join(root, 'words', 'more.txt'), 'other word\n');
  fs.mkdirSync(path.join(root, 'casts'));
  const input = path.join(root, 'casts', 'a.cast');
  fs.writeFileSync(input, serializeCast(castOf([1, 'o', 'echo secret plan and other word\r\n'], [2418, 'o', 'x'])));
  const r = run(['redact', input, '--terms', path.join(root, 'words', 'more.txt')], { cwd: root, project: root });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const copy = path.join(root, 'out', 'casts', 'a.redacted.cast');
  const side = JSON.parse(fs.readFileSync(`${copy}.terms.json`, 'utf8'));
  assert.deepEqual(side.termFiles.sort(), ['redact-terms.txt', 'words/more.txt']);
  assert.equal(run(['video', copy], { cwd: root, project: root }).status, 2, 'clean copy: only the render plan stops it');
  fs.rmSync(path.join(root, 'words', 'more.txt'));
  const gone = run(['video', copy], { cwd: root, project: root });
  assert.equal(gone.status, 1, gone.stderr);
  assert.match(gone.stderr, /words\/more\.txt.*is gone/);
  // it says exactly what to do: put the file back where it was, or drop the stale sidecar and redact again
  for (const r of [gone, run(['redact', copy, '--check'], { cwd: root, project: root })]) {
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes(`Restore it at ${fs.realpathSync(root)}/words/more.txt`) || r.stderr.includes(`Restore it at ${root}/words/more.txt`), r.stderr);
    assert.match(r.stderr, /or delete .*a\.redacted\.cast\.terms\.json and run yt cast redact on the original cast again/);
    assert.doesNotMatch(r.stderr, /--terms/);
  }
});

// Third review: passwords on a command line, a key that word wrap pushed past "KEY: ", all-digit tokens

test('passwords on a command line are covered: the prose rule only reads after ": "', () => {
  const cases = [
    ['mysql -u root --password=supersecret -h localhost', 'supersecret'],
    ['PGPASSWORD=postgresadmin psql -U app', 'postgresadmin'],
    ['GET /cb?client_secret=hunterhunter&state=1', 'hunterhunter'],
    ['token=12345678901234567890', '12345678901234567890'],
  ];
  for (const [line, value] of cases) {
    const text = strip(outText(redacted(castOf([0.1, 'o', `${line}\r\n`]))));
    assert.ok(!text.includes(value), `${line} -> ${text}`);
  }
  const prose = strip(outText(redacted(castOf([0.1, 'o', 'Password: required for this account\r\n']))));
  assert.ok(prose.includes('required for'), prose);
});

test('a key pushed to the next line after "KEY: " is covered, and the gate refuses it; a login prompt still is not joined', () => {
  const hex = 'a8f9c2e1b7d4' + '5f6a7b8c9d0e1f2a3b4c5d6e7f8a';
  const jwt = 'eyJ' + 'hbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcDEF123_-x';
  for (const [first, value] of [['FREESOUND_API_KEY: ', hex], ['api_token: ', jwt], ['secret: ', 'Zx9' + 'qL2mN7pR4tV8']]) {
    const cast = castOf([0.1, 'o', `${first}\r\n${value}\r\n$ ls\r\n`]);
    assert.equal(scanCast(cast, all()).length, 1, first);
    const text = strip(outText(redacted(cast)));
    assert.ok(!text.includes(value.slice(0, 8)) && !text.includes(value.slice(-6)), `${first} -> ${text}`);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-keywrap-'));
  const input = path.join(dir, 'a.cast');
  fs.writeFileSync(input, serializeCast(castOf([1, 'o', `FREESOUND_API_KEY: \r\n${hex}\r\n`], [2418, 'o', 'x'])));
  const gate = run(['video', input], { cwd: dir });
  assert.equal(gate.status, 1, gate.stderr);
  assert.match(gate.stderr, /1 private match/);
  // a prompt followed by prose stays apart
  const login = strip(outText(redacted(castOf([0.1, 'o', `x@test-box's password: \r\nWelcome to Ubuntu 24.04 LTS\r\nLast login: Mon\r\n`]))));
  assert.ok(login.includes('Welcome to Ubuntu'), login);
});

test('one leftover gives one STILL VISIBLE line', () => {
  const left = recheck(castOf([0.1, 'o', `${chunks(KEY, 80).join('\r\n')}\r\n`]), all());
  assert.equal(left.length, 1, left.join('\n'));
});
