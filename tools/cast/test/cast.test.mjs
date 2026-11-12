import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { cleanForRender, cutCast, lengthOf, parseCast, serializeCast, toOffset } from '../lib/cast.mjs';

const START = Date.UTC(2026, 10, 2, 9, 0, 0) / 1000;
const sample = () => ({
  header: { version: 3, term: { cols: 20, rows: 4 }, timestamp: START },
  events: [[0.5, 'o', 'one\r\n'], [1.0, 'o', 'two\r\n'], [2.0, 'o', 'three x\r\n'], [1.5, 'o', 'four\r\n'], [0.1, 'x', '0']],
});

test('parse and serialize round-trip', () => {
  const text = serializeCast(sample());
  assert.deepEqual(parseCast(text), sample());
  assert.throws(() => parseCast('{"version":2}\n'), /version 2/);
});

test('cut keeps the screen at "from", replayed at once, and the events up to "to"', () => {
  // events land at 0.5, 1.5, 3.5, 5.0, 5.1 s
  const clip = cutCast(sample(), 2, 5);
  assert.deepEqual(clip.events.map((e) => e[2]), ['one\r\n', 'two\r\n', 'three x\r\n', 'four\r\n']);
  assert.deepEqual(clip.events.map((e) => e[0]), [0, 0, 1.5, 1.5]);
  assert.equal(clip.header.timestamp, START + 2);
  assert.equal(lengthOf(clip), 3);
});

test('wall-clock times count from the cast start on its own day', () => {
  const h = sample().header;
  const local = new Date(START * 1000);
  const hhmm = `${local.getHours()}:${String(local.getMinutes() + 1).padStart(2, '0')}`;
  assert.equal(toOffset(h, hhmm), 60);
  assert.equal(toOffset(h, '90'), 90);
  assert.equal(toOffset(h, undefined), null);
});

test('no-break spaces become plain spaces in output only', () => {
  const clean = cleanForRender(sample());
  assert.equal(clean.events[2][2], 'three x\r\n');
  assert.equal(clean.events[4][2], '0');
});

test('window title and cwd sequences (OSC 0, 1, 2, 7) with the user, host and paths are dropped before rendering', () => {
  const ESC = '\x1b';
  const BEL = '\x07';
  const ST = `${ESC}\\`;
  const cast = {
    header: sample().header,
    events: [
      [0.1, 'o', `${ESC}]2;me@my-mac:~/Desktop/web/youtube/mdc${BEL}$ ls\r\n`],
      [0.1, 'o', `${ESC}]7;file://my-mac.local/Users/me/Desktop/web${ST}a.txt\r\n`],
      [0.1, 'o', `${ESC}]0;me@my-mac: zsh${BEL}${ESC}]1;zsh${ST}done\r\n`],
      // a sequence split over two events is still dropped whole
      [0.1, 'o', `x${ESC}]2;me@my-`],
      [0.1, 'o', `mac:~/secret${BEL}y\r\n`],
      // colours and other OSC sequences (a hyperlink, OSC 8) are left alone
      [0.1, 'o', `${ESC}[32mgreen${ESC}[0m ${ESC}]8;;https://example.com${BEL}link${ESC}]8;;${BEL}\r\n`],
      [0.1, 'i', `${ESC}]2;typed${BEL}`],
    ],
  };
  const out = cleanForRender(cast).events;
  assert.deepEqual(out.map((e) => e[2]), [
    '$ ls\r\n',
    'a.txt\r\n',
    'done\r\n',
    'x',
    'y\r\n',
    `${ESC}[32mgreen${ESC}[0m ${ESC}]8;;https://example.com${BEL}link${ESC}]8;;${BEL}\r\n`,
    `${ESC}]2;typed${BEL}`,
  ]);
  assert.doesNotMatch(out.map((e) => e[2]).join(''), /my-mac|\/Users\/me|secret/);
  assert.deepEqual(out.map((e) => e[0]), cast.events.map((e) => e[0]), 'timing is kept');
});

test('the other folder and host sequences (OSC 6, 1337 CurrentDir and RemoteHost, 633) and one cut off by another ESC are dropped too', () => {
  const ESC = '\x1b';
  const BEL = '\x07';
  const ST = `${ESC}\\`;
  const cast = {
    header: sample().header,
    events: [
      [0.1, 'o', `${ESC}]6;file://my-mac.local/Users/me/a.txt${BEL}a\r\n`],
      [0.1, 'o', `${ESC}]1337;CurrentDir=/Users/me/Desktop${BEL}${ESC}]1337;RemoteHost=me@my-mac${ST}b\r\n`],
      [0.1, 'o', `${ESC}]633;P;Cwd=/Users/me/Desktop${BEL}${ESC}]633;E;ls /Users/me${BEL}${ESC}]633;A${ST}c\r\n`],
      // a title that never ends: the next ESC cuts it off, and what follows is kept
      [0.1, 'o', `${ESC}]2;me@my-mac:~/secret${ESC}[32md${ESC}[0m\r\n`],
      // cut off at the end of one event and finished by an ESC in the next
      [0.1, 'o', `e${ESC}]1337;CurrentDir=/Users/me/se`],
      [0.1, 'o', `cret${ESC}[1mf${ESC}[0m\r\n`],
      // other OSC 1337 commands are not about folders and stay
      [0.1, 'o', `${ESC}]1337;SetMark${BEL}g\r\n`],
    ],
  };
  const out = cleanForRender(cast).events.map((e) => e[2]);
  assert.deepEqual(out, ['a\r\n', 'b\r\n', 'c\r\n', `${ESC}[32md${ESC}[0m\r\n`, 'e', `${ESC}[1mf${ESC}[0m\r\n`, `${ESC}]1337;SetMark${BEL}g\r\n`]);
  assert.doesNotMatch(out.join(''), /my-mac|\/Users\/me|secret/);
});

const haveAgg = spawnSync('which', ['agg']).status === 0 && spawnSync('which', ['ffmpeg']).status === 0;
test('renders a cast to a 30 fps MP4', { skip: haveAgg ? false : 'agg or ffmpeg not installed' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast2video-test-'));
  const cast = path.join(dir, 't.cast');
  fs.writeFileSync(cast, serializeCast(sample()));
  const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs');
  const r = spawnSync(process.execPath, [yt, 'cast', 'video', cast, '--from', '1', '--out', path.join(dir, 'out.mp4')], { encoding: 'utf8', cwd: dir, env: { ...process.env, YT_PROJECT: '' } });
  assert.equal(r.status, 0, r.stderr);
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', path.join(dir, 'out.mp4')], { encoding: 'utf8' });
  assert.equal(probe.stdout.trim(), '30/1');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('yt cast video refuses a speed that is not a positive number', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-speed-'));
  const cast = path.join(dir, 'a.cast');
  fs.writeFileSync(cast, serializeCast(sample()));
  const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs');
  for (const bad of ['x', '0', '-2', '1; rm']) {
    const r = spawnSync(process.execPath, [yt, 'cast', 'video', cast, '--speed', bad], { encoding: 'utf8', cwd: dir, env: { ...process.env, YT_PROJECT: '' } });
    assert.equal(r.status, 2, bad);
    assert.match(r.stderr, /--speed takes a positive number/);
  }
});

test('the cast look comes from config', async () => {
  const { loadConfig } = await import('../../core/lib/project.mjs');
  const { aggArgs } = await import('../lib/render.mjs');
  const { config } = loadConfig(null);
  const args = aggArgs(config.cast, { speed: 2, input: 'in.cast', output: 'out.gif', home: '/Users/x' });
  assert.equal(args[args.indexOf('--theme') + 1], config.cast.theme);
  assert.equal(args[args.indexOf('--font-size') + 1], String(config.cast.fontSize));
  assert.equal(args[args.indexOf('--speed') + 1], '2');
  assert.ok(args.includes('/Users/x/Library/Fonts'));
  assert.deepEqual(args.slice(-2), ['in.cast', 'out.gif']);
});
