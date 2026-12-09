import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { parseCast } from '../lib/cast.mjs';
import { buildDemo, demoFileName, localDate } from '../lib/demo.mjs';

const START = Date.UTC(2026, 11, 8, 9, 0, 0) / 1000;
const text = (cast) => cast.events.map((e) => e[2]).join('');
const length = (cast) => cast.events.reduce((t, e) => t + e[0], 0);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const noRun = () => {
  throw new Error('no command should run');
};

test('the file is named <name>-YYYY-MM-DD.cast, from the local date', () => {
  assert.equal(demoFileName('files', '2026-12-08'), 'files-2026-12-08.cast');
  assert.match(localDate(new Date(2026, 11, 8, 23, 59)), /^2026-12-08$/);
  assert.throws(() => demoFileName('a/b', '2026-12-08'), /name/);
  assert.throws(() => demoFileName('files', '12-08-2026'), /date/);
});

test('the header has the window size and the start time; no env, no command', () => {
  const cast = buildDemo({ cols: 100, rows: 28, steps: [{ print: ['hi'] }] }, { runCommand: noRun, now: START });
  assert.deepEqual(cast.header, { version: 3, term: { cols: 100, rows: 28 }, timestamp: START });
  assert.deepEqual(parseCast(JSON.stringify(cast.header) + '\n' + cast.events.map((e) => JSON.stringify(e)).join('\n')).header, cast.header);
});

test('a type step types the command one character at a time at the typing speed, then Enter', () => {
  const cast = buildDemo({ cols: 80, rows: 24, prompt: '$ ', typeSpeed: 0.1, enterPause: 0.5, steps: [{ type: 'ls' }] }, { runCommand: noRun, now: START });
  assert.equal(text(cast), '$ ls\r\n');
  const typed = cast.events.filter((e) => e[2] === 'l' || e[2] === 's');
  assert.equal(typed.length, 2);
  near(typed[0][0], 0.1);
  near(typed[1][0], 0.1);
  const enter = cast.events.at(-1);
  assert.equal(enter[2], '\r\n');
  near(enter[0], 0.5);
});

test('a step can set its own typing speed', () => {
  const cast = buildDemo({ typeSpeed: 0.1, enterPause: 0, steps: [{ type: 'ab', speed: 0.3 }] }, { runCommand: noRun, now: START });
  near(cast.events.find((e) => e[2] === 'a')[0], 0.3);
});

test('a run step types the command, runs it in the script folder and prints each output line at the line pace', () => {
  const calls = [];
  const runCommand = (cmd, cwd) => {
    calls.push([cmd, cwd]);
    return 'one\ntwo\n';
  };
  const cast = buildDemo({ prompt: '$ ', typeSpeed: 0.01, enterPause: 0, linePace: 0.2, steps: [{ run: 'du -sh .' }] }, { runCommand, cwd: '/work', now: START });
  assert.deepEqual(calls, [['du -sh .', '/work']]);
  assert.equal(text(cast), '$ du -sh .\r\none\r\ntwo\r\n');
  const lines = cast.events.slice(-2);
  near(lines[0][0], 0.2);
  near(lines[1][0], 0.2);
});

test('a run step with an output list prints that and runs nothing', () => {
  const cast = buildDemo({ prompt: '> ', typeSpeed: 0, enterPause: 0, linePace: 0, steps: [{ run: 'make', output: ['built', 'ok'] }] }, { runCommand: noRun, now: START });
  assert.equal(text(cast), '> make\r\nbuilt\r\nok\r\n');
});

test('a scroll step prints a file line by line at the pace, then waits', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-scroll-'));
  fs.writeFileSync(path.join(dir, 'a.ts'), 'const a = 1;\nconst b = 2;\n');
  const cast = buildDemo({ linePace: 0.03, steps: [{ scroll: 'a.ts', pace: 0.5, after: 0.8 }] }, { runCommand: noRun, cwd: dir, now: START });
  assert.equal(text(cast).replace(/\r\n$/, ''), 'const a = 1;\r\nconst b = 2;');
  near(cast.events[0][0], 0.5);
  near(length(cast), 0.5 + 0.5 + 0.8);
  assert.throws(() => buildDemo({ steps: [{ scroll: 'missing.ts' }] }, { runCommand: noRun, cwd: dir, now: START }), /missing\.ts/);
});

test('a highlighted scroll asks the runner for bat and prints what it returns', () => {
  const seen = [];
  const runCommand = (cmd) => {
    seen.push(cmd);
    return '\x1b[32mcolour\x1b[0m\n';
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-bat-'));
  fs.writeFileSync(path.join(dir, 'a.ts'), 'x\n');
  const cast = buildDemo({ cols: 90, steps: [{ scroll: 'a.ts', highlight: true }] }, { runCommand, cwd: dir, now: START });
  assert.match(seen[0], /^bat .*--terminal-width=90.*a\.ts/);
  assert.match(text(cast), /colour/);
});

test('a pause moves the next event, and a pause at the end is kept in the length', () => {
  const cast = buildDemo({ steps: [{ pause: 1.5 }, { print: ['x'] }, { pause: 2 }] }, { runCommand: noRun, now: START });
  near(cast.events[0][0], 1.5);
  near(length(cast), 1.5 + 0.05 + 2);
});

test('a bad script is refused with the step named', () => {
  const b = (s) => () => buildDemo(s, { runCommand: noRun, now: START });
  assert.throws(b({ steps: [] }), /no steps/);
  assert.throws(b({ steps: [{ dance: 1 }] }), /step 1/);
  assert.throws(b({ steps: [{ pause: -1 }] }), /pause/);
  assert.throws(b({ cols: 5, steps: [{ pause: 1 }] }), /cols/);
  assert.throws(b({ steps: [{ type: 'a', speed: -1 }] }), /speed/);
});

// the command

const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs');
const run = (args, opts = {}) => spawnSync(process.execPath, [yt, 'cast', ...args], { encoding: 'utf8', cwd: opts.cwd, env: { ...process.env, YT_PROJECT: opts.project ?? '' } });
const today = localDate(new Date());

function videoFolder(script) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-demo-'));
  const outDir = path.join(root, 'out');
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: outDir } }));
  fs.mkdirSync(path.join(root, 'casts'));
  fs.writeFileSync(path.join(root, 'demo.json'), JSON.stringify(script));
  return { root, outDir };
}

test('yt cast demo writes <name>-<date>.cast to the output folder with a demo sidecar, never to casts/', () => {
  const { root, outDir } = videoFolder({ name: 'files', cols: 80, rows: 20, typeSpeed: 0, enterPause: 0, linePace: 0, steps: [{ run: 'x', output: ['a.mix', 'b.exe'] }, { pause: 0.1 }] });
  const r = run(['demo', 'demo.json'], { cwd: root, project: root });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const cast = path.join(outDir, 'casts', `files-${today}.cast`);
  assert.ok(fs.existsSync(cast), r.stdout);
  assert.deepEqual(fs.readdirSync(path.join(root, 'casts')), []);
  const header = parseCast(fs.readFileSync(cast, 'utf8')).header;
  assert.deepEqual(header.term, { cols: 80, rows: 20 });
  const side = JSON.parse(fs.readFileSync(`${cast}.demo.json`, 'utf8'));
  assert.equal(side.demo, true);
  assert.equal(side.recordedOn, today);
  assert.match(side.note, /demo recorded on/);
  assert.match(side.note, /not the original moment/);
  assert.match(r.stdout, /0 found/);
  assert.match(r.stdout, /demo/i);
  // the same name on the same day is not overwritten without --force
  const again = run(['demo', 'demo.json'], { cwd: root, project: root });
  assert.equal(again.status, 1);
  assert.match(again.stderr, /--force/);
  assert.equal(run(['demo', 'demo.json', '--force'], { cwd: root, project: root }).status, 0);
});

test('yt cast demo refuses a demo whose output has private text, writes nothing, and lists the finds masked', () => {
  const tok = 'ghp_' + 'Ab3dEf9hIj1kLm2nOp4qRs5tUv6wXy7zA8bC';
  const { root, outDir } = videoFolder({ name: 'leak', typeSpeed: 0, enterPause: 0, linePace: 0, steps: [{ run: 'env', output: [`TOKEN=${tok}`] }] });
  const r = run(['demo', 'demo.json'], { cwd: root, project: root });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /private/);
  assert.doesNotMatch(r.stdout + r.stderr, /Ab3dEf9hIj1k/);
  assert.equal(fs.existsSync(path.join(outDir, 'casts')) ? fs.readdirSync(path.join(outDir, 'casts')).length : 0, 0, 'nothing is written');
});

test('yt cast demo --redact draws the finds over, writes the redacted cast with its terms sidecar and the check passes', () => {
  const tok = 'ghp_' + 'Ab3dEf9hIj1kLm2nOp4qRs5tUv6wXy7zA8bC';
  const { root, outDir } = videoFolder({ name: 'leak', typeSpeed: 0, enterPause: 0, linePace: 0, steps: [{ run: 'env', output: [`TOKEN=${tok}`, '$ plain'] }] });
  const r = run(['demo', 'demo.json', '--redact'], { cwd: root, project: root });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const cast = path.join(outDir, 'casts', `leak-${today}.cast`);
  assert.doesNotMatch(fs.readFileSync(cast, 'utf8'), /Ab3dEf9hIj1k/);
  assert.match(fs.readFileSync(cast, 'utf8'), /plain/);
  assert.ok(fs.existsSync(`${cast}.terms.json`));
  assert.equal(run(['redact', cast, '--check'], { cwd: root, project: root }).status, 0);
  assert.equal(JSON.parse(fs.readFileSync(`${cast}.demo.json`, 'utf8')).redacted, true);
});

test('yt cast demo refuses an --out folder that is a raw folder', () => {
  const { root } = videoFolder({ name: 'x', steps: [{ print: ['hi'] }] });
  const r = run(['demo', 'demo.json', '--out', path.join(root, 'casts')], { cwd: root, project: root });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /raw folder/);
});

test('yt cast demo outside a video folder needs --out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-demo-free-'));
  fs.writeFileSync(path.join(dir, 'demo.json'), JSON.stringify({ name: 'free', steps: [{ print: ['hi'] }] }));
  const none = run(['demo', 'demo.json'], { cwd: dir });
  assert.equal(none.status, 2);
  assert.match(none.stderr, /--out/);
  const ok = run(['demo', 'demo.json', '--out', path.join(dir, 'o')], { cwd: dir });
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(fs.existsSync(path.join(dir, 'o', `free-${today}.cast`)));
});

const haveAgg = spawnSync('which', ['agg']).status === 0 && spawnSync('which', ['ffmpeg']).status === 0;
test('yt cast demo --video renders the demo to an MP4', { skip: haveAgg ? false : 'agg or ffmpeg not installed' }, () => {
  const { root, outDir } = videoFolder({ name: 'vid', cols: 40, rows: 8, typeSpeed: 0.02, enterPause: 0.1, linePace: 0.05, steps: [{ run: 'ls', output: ['a', 'b'] }, { pause: 0.3 }] });
  const r = run(['demo', 'demo.json', '--video'], { cwd: root, project: root });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(fs.existsSync(path.join(outDir, 'casts', `vid-${today}.mp4`)), r.stdout);
});
