import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../../core/lib/project.mjs';
import { validate } from '../../core/lib/validate.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { artifactBindings, artifactFlags, artifactRows, artifactSettings, captureWindows, durationOf, measureArtifactWindow, mergeWindows, powerLufs, readJson, silentOnPurpose } from '../lib/artifact.mjs';
import { buildArtifact, eventsFor, mixArtifact, wireArtifact } from '../lib/artifact-build.mjs';

const yt = fileURLToPath(new URL('../../yt/yt.mjs', import.meta.url));
const tmp = (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-artifact-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
};
const save = (file, obj) => fs.writeFileSync(file, JSON.stringify(obj));
const tone = (sec = 0.4, amp = 0.5) => Float32Array.from({ length: Math.round(sec * 48000) }, (_, i) => amp * Math.sin(i * 2 * Math.PI * 1000 / 48000));
const ff = (args) => {
  const r = spawnSync(process.platform === 'darwin' ? 'taskpolicy' : 'ffmpeg', [...(process.platform === 'darwin' ? ['-c', 'utility', 'ffmpeg'] : []), '-v', 'error', '-y', '-threads', '8', '-filter_threads', '1', ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr ?? r.error?.message);
};
const rawCut = (beats) => ({ fps: 30, width: 160, height: 90, media: { A: 'take.mp4', ALIAS: 'take.mp4' }, beats: beats ?? [{ label: 'Battle', src: 'A', in: 0, dur: 2 }] });
function fixture(t) {
  const root = tmp(t);
  const local = { slug: 'artifact-test', title: 'Artifact test', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, audio: { artifact: 'artifact-sound.json' }, paths: { output: path.join(root, 'out') } };
  save(path.join(root, 'video.json'), local);
  fs.mkdirSync(path.join(root, 'sounds'));
  ff(['-f', 'lavfi', '-i', 'color=s=160x90:r=30:d=3', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', path.join(root, 'take.mp4')]);
  ff(['-f', 'lavfi', '-i', 'sine=f=1000:d=0.4', '-c:a', 'pcm_s16le', path.join(root, 'sounds', 'fire.wav')]);
  save(path.join(root, 'events.json'), [{ at: 0.4, sound: 'fire.wav', db: -10, pan: -0.4, why: 'recorded event' }]);
  const spec = { soundSet: 'sounds', captures: { A: { file: 'take.mp4', events: 'events.json', round: 'r1' } }, farFire: { sounds: ['fire.wav'], gapSec: [0.25, 0.3] }, levels: { distant: -8 }, roundBoosts: { r1: { distant: 2 } } };
  save(path.join(root, 'artifact-sound.json'), spec);
  const file = path.join(root, 'cut.json'), raw = rawCut();
  save(file, raw);
  return { root, file, raw, config: loadConfig(root).config, spec };
}

test('video config and beat schema accept sound intent and reject empty reasons', () => {
  assert.deepEqual(validate('video', { slug: 'x', title: 'Test', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, audio: { artifact: 'artifact-sound.json' } }), []);
  for (const artifactSound of [true, { silent: 'Paused game' }]) {
    const raw = rawCut([{ label: 'One', src: 'A', in: 0, dur: 1, artifactSound }]);
    assert.deepEqual(validate('cut', raw), []);
    assert.deepEqual(readCut(raw).beats[0].artifactSound, artifactSound);
  }
  for (const bad of [false, { silent: '' }, { silent: '   ' }, { silent: 'why', other: true }]) {
    const raw = rawCut([{ label: 'One', src: 'A', in: 0, dur: 1, artifactSound: bad }]);
    assert.ok(validate('cut', raw).length);
    assert.throws(() => readCut(raw), /artifactSound/);
  }
  assert.equal(silentOnPurpose({ silent: 'Reason' }), true);
});

test('K-weighted power counts silence, stereo energy and very short windows', () => {
  assert.equal(powerLufs(new Float32Array(48000)), -Infinity);
  const x = tone(1, 0.1), lufs = powerLufs(x);
  assert.ok(lufs > -24 && lufs < -22, lufs);
  const stereo = Float32Array.from({ length: x.length * 2 }, (_, i) => x[Math.floor(i / 2)]);
  assert.ok(Math.abs(powerLufs(stereo, 2) - lufs - 3.0103) < 0.01);
  const padded = new Float32Array(x.length * 2); padded.set(x);
  assert.ok(Math.abs(powerLufs(padded) - lufs + 3.0103) < 0.1);
  assert.ok(Number.isFinite(powerLufs(tone(0.05))));
});

test('source windows use normalized in/out/pad and do not multiply by speed', () => {
  const cut = readCut(rawCut([
    { label: 'Fast', src: 'A', in: '0:10', out: 14, pad: 1, speed: 2 },
    { label: 'Alias', src: 'ALIAS', in: 13, dur: 3 },
    { label: 'Quiet', src: 'A', in: 30, dur: 1, artifactSound: { silent: 'Pause' } },
  ]));
  assert.deepEqual(captureWindows(cut, { A: { capture: 'A', offsetSec: 0 }, ALIAS: { capture: 'A', offsetSec: 0 } }, 'A'), [[9, 16]]);
  assert.deepEqual(mergeWindows([[4, 8], [1, 3], [2, 5], [10, 11]]), [[1, 8], [10, 11]]);
});

test('mixing is seeded, pans events, masks unused time and adds no default bed', () => {
  const args = { durationSec: 2, windows: [[0.5, 1]], events: [{ at: 0.5, sound: 'fire', pan: -1, pitchSpread: 0 }], load: () => tone() };
  const a = mixArtifact(args), b = mixArtifact(args);
  assert.deepEqual(a.samples, b.samples);
  assert.ok(a.samples.some((v, i) => i % 2 === 0 && Math.abs(v) > 0.1));
  assert.ok(a.samples.every((v, i) => i % 2 === 0 || Math.abs(v) < 1e-8));
  assert.ok(a.samples.subarray(0, 4800).every((v) => v === 0));
  assert.ok(a.samples.subarray(72000 * 2).every((v) => v === 0));
  assert.ok(mixArtifact({ ...args, events: [] }).samples.every((v) => v === 0));
  assert.throws(() => mixArtifact({ ...args, events: [{ at: 0.5, sound: 'fire', pan: 5 }] }), /pan/);
  assert.throws(() => mixArtifact({ ...args, farFire: { sounds: [] } }), /sounds/);
  const tail = mixArtifact({ durationSec: 4, windows: [[3, 3.5]], events: [{ at: 0, sound: 'long.wav', pitchSpread: 0 }], load: () => tone(4) });
  assert.ok(powerLufs(tail.samples.subarray(3 * 48000 * 2, 3.5 * 48000 * 2), 2) > -20);
});

test('distant sample layer and boosts raise power without generating wind', () => {
  const args = { durationSec: 1, windows: [[0, 1]], events: [], farFire: { sounds: [{ sound: 'fire', weight: 2, db: -24 }], gapSec: [0.25, 0.3] }, levels: { distant: -8 }, load: () => tone() };
  const a = mixArtifact(args), b = mixArtifact({ ...args, gainDb: 5 });
  assert.ok(a.events.every((e) => e.sound === 'fire' && e.inferred));
  assert.ok(Math.abs(powerLufs(b.samples, 2) - powerLufs(a.samples, 2) - 5) < 0.1);
});

test('adapter stdin contains capture data and source windows, malformed output fails', (t) => {
  const root = tmp(t), adapter = path.join(root, 'map.mjs');
  fs.writeFileSync(adapter, 'let text=""; for await(const c of process.stdin) text+=c; const r=JSON.parse(text); console.log(JSON.stringify([{at:r.windows[0][0],sound:r.capture.sample,why:r.key}]));');
  const settings = { adapter: [process.execPath, adapter], captures: { A: { sample: 'fire.wav' } } };
  assert.deepEqual(eventsFor({ root }, settings, 'A', [[2, 4]], 5), [{ at: 2, sound: 'fire.wav', why: 'A' }]);
  fs.writeFileSync(adapter, 'console.log("bad")');
  assert.throws(() => eventsFor({ root }, settings, 'A', [], 5), /stdout must be JSON/);
  fs.writeFileSync(adapter, 'process.exit(2)');
  assert.throws(() => eventsFor({ root }, settings, 'A', [], 5), /adapter A/);
});

test('audit fails missing, silent, quiet and muted audio, honors intent and measures every source window', () => {
  const raw = rawCut([
    { label: 'Fast', src: 'A', in: 1, dur: 4, speed: 2, artifactSound: true, gain: -5 },
    { label: 'Muted', src: 'A', in: 0, dur: 1, mute: true, artifactSound: true },
    { label: 'Deliberate', src: 'A', in: 0, dur: 1, artifactSound: { silent: 'Pause' } },
    { label: 'Own', src: 'A', in: 0, dur: 1, ownSound: true },
  ]);
  const calls = [];
  const rows = artifactRows({ root: '/v', config: {}, raw }, { measure: (...args) => { calls.push(args); return -51; } });
  assert.equal(rows.length, 3);
  assert.deepEqual(calls[0].slice(1), [1, 4, -5]);
  assert.equal(rows[1].t, 2);
  assert.match(rows[1].error, /muted/);
  assert.equal(artifactFlags(rows).length, 3);
  assert.equal(artifactFlags(artifactRows({ root: '/v', config: {}, raw }, { measure: () => -50 })).length, 1);
  assert.equal(artifactRows({ root: '/v', config: {}, raw }, { measure: () => { throw new Error('missing stream'); } })[0].ok, false);
  assert.equal(artifactRows({ root: '/v', config: {}, raw }, { measure: () => -Infinity })[0].lufs, null);
});

test('build, stream-copy wire and verify work through aliases, reruns and changed stems', (t) => {
  const ctx = fixture(t);
  const original = fs.readFileSync(path.join(ctx.root, 'take.mp4'));
  const built = buildArtifact(ctx);
  assert.equal(built.length, 1);
  assert.ok(built[0].events > 3);
  assert.ok(Math.abs(durationOf(built[0].stem) - 3) < 0.001);
  assert.deepEqual(wireArtifact(ctx), { muxed: 1, repointed: 2 });
  ctx.raw = readJson(ctx.file);
  assert.equal(ctx.raw.media.A, ctx.raw.media.ALIAS);
  const dest = ctx.raw.media.A, before = fs.statSync(dest).mtimeMs;
  assert.deepEqual(wireArtifact(ctx), { muxed: 0, repointed: 0 });
  assert.equal(fs.statSync(dest).mtimeMs, before);
  assert.ok(artifactRows(ctx).every((r) => r.ok));
  const videoHash = (file) => spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'hash', '-'], { encoding: 'utf8' }).stdout;
  assert.equal(videoHash(dest), videoHash(path.join(ctx.root, 'take.mp4')));
  save(path.join(ctx.root, 'levels.json'), { A: -3 });
  ctx.spec.trims = 'levels.json'; save(path.join(ctx.root, 'artifact-sound.json'), ctx.spec);
  buildArtifact(ctx);
  assert.deepEqual(wireArtifact(ctx), { muxed: 1, repointed: 0 });
  assert.deepEqual(fs.readFileSync(path.join(ctx.root, 'take.mp4')), original);
  assert.deepEqual(readJson(path.join(ctx.root, 'cut.before-artifact-sound.json')), rawCut());
  const state = readJson(path.join(artifactSettings(ctx).out, 'wired.json'));
  assert.equal(state[dest].source, path.join(ctx.root, 'take.mp4'));
  // A re-rendered picture invalidates the mux even when the stem has not changed.
  const sourceTime = new Date(Date.now() + 1000);
  fs.utimesSync(path.join(ctx.root, 'take.mp4'), sourceTime, sourceTime);
  assert.deepEqual(wireArtifact(ctx), { muxed: 1, repointed: 0 });
  // The public dispatch is exercised with real video config and hermetic lock paths.
  const cli = (args) => spawnSync(process.execPath, [yt, 'audio', 'artifact', ...args], { cwd: ctx.root, encoding: 'utf8', env: { ...process.env, YT_HEAVY_LOCK: path.join(ctx.root, 'locks') } });
  for (const action of ['build', 'wire', 'verify']) {
    const r = cli([action, '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(JSON.parse(r.stdout));
  }
  assert.equal(cli(['nope']).status, 1);
  ctx.raw.media.A = path.join(ctx.root, 'take.mp4'); save(ctx.file, ctx.raw);
  const bad = cli(['verify', '--json']);
  assert.equal(bad.status, 1, bad.stderr);
  assert.equal(JSON.parse(bad.stdout)[0].ok, false);
  const stateDir = path.join(ctx.config.paths.output, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  save(path.join(stateDir, 'recording.json'), {});
  const recording = cli(['build']);
  assert.equal(recording.status, 1);
  assert.match(recording.stderr, /OBS is recording/);
});

test('binding offsets rebuild the original capture window and wire a derived clip', (t) => {
  const ctx = fixture(t);
  ff(['-i', path.join(ctx.root, 'take.mp4'), '-t', '1', '-c', 'copy', path.join(ctx.root, 'marked.mp4')]);
  ctx.raw = rawCut([{ label: 'Marked', src: 'MARK', in: 0, dur: 1 }]);
  ctx.raw.media.MARK = 'marked.mp4'; save(ctx.file, ctx.raw);
  ctx.spec.bindings = { MARK: { capture: 'A', offsetSec: 1 } }; save(path.join(ctx.root, 'artifact-sound.json'), ctx.spec);
  const settings = artifactSettings(ctx), cut = readCut(ctx.raw, { config: ctx.config });
  const binds = artifactBindings({ ...ctx, cut, settings });
  assert.deepEqual(captureWindows(cut, binds, 'A'), [[1, 2]]);
  buildArtifact(ctx); wireArtifact(ctx);
  assert.ok(artifactRows({ ...ctx, raw: readJson(ctx.file) }).every((r) => r.ok));
});

test('silent rebuilds fail before publishing stems and bad inputs fail clearly', (t) => {
  const ctx = fixture(t);
  delete ctx.spec.farFire; save(path.join(ctx.root, 'events.json'), []); save(path.join(ctx.root, 'artifact-sound.json'), ctx.spec);
  assert.throws(() => buildArtifact(ctx), /artifact sound failed/);
  assert.ok(!fs.existsSync(path.join(artifactSettings(ctx).out, 'stems', 'A.wav')));
  ctx.spec.captures.A.events = 'missing.json'; save(path.join(ctx.root, 'artifact-sound.json'), ctx.spec);
  assert.throws(() => buildArtifact(ctx), /ENOENT/);
  ctx.spec.captures = { '../bad': { file: 'take.mp4', events: 'events.json' } }; save(path.join(ctx.root, 'artifact-sound.json'), ctx.spec);
  assert.throws(() => artifactSettings(ctx), /safe key/);
  ctx.spec.captures = { A: { file: 'take.mp4' } }; save(path.join(ctx.root, 'artifact-sound.json'), ctx.spec);
  assert.throws(() => artifactSettings(ctx), /needs events or an adapter/);
});

test('real window measurement fails quiet audio, includes silent tails and rejects truncated reads', (t) => {
  const root = tmp(t), file = path.join(root, 'quiet.wav');
  ff(['-f', 'lavfi', '-i', 'sine=f=1000:d=1', '-af', 'volume=-60dB', '-c:a', 'pcm_f32le', file]);
  assert.ok(measureArtifactWindow(file, 0, 1) < -50);
  assert.throws(() => measureArtifactWindow(file, 0.8, 1), /ends before/);
  ff(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '0.1', file]);
  assert.equal(measureArtifactWindow(file, 0, 0.1), -Infinity);
});

test('unused and deliberately silent captures do not require stems when wiring', (t) => {
  const ctx = fixture(t);
  ctx.raw.beats[0].artifactSound = { silent: 'The owner chose silence' };
  save(ctx.file, ctx.raw);
  assert.deepEqual(buildArtifact(ctx), []);
  assert.deepEqual(wireArtifact(ctx), { muxed: 0, repointed: 0 });
  assert.deepEqual(readJson(ctx.file).media, ctx.raw.media);
});

test('samples cannot escape their sound set and muted beats cannot pass a rebuild', (t) => {
  const ctx = fixture(t);
  fs.symlinkSync(path.join(ctx.root, 'take.mp4'), path.join(ctx.root, 'sounds', 'escape.wav'));
  save(path.join(ctx.root, 'events.json'), [{ at: 0.5, sound: 'escape.wav' }]);
  assert.throws(() => buildArtifact(ctx), /outside soundSet/);
  save(path.join(ctx.root, 'events.json'), [{ at: 0.5, sound: 'fire.wav' }]);
  ctx.raw.beats[0].mute = true;
  assert.throws(() => buildArtifact(ctx), /muted/);
});

test('artifact build reuses a stem when nothing that makes it changed, rebuilds it when a window moves, and --full forces it', (t) => {
  const ctx = fixture(t);
  const first = buildArtifact(ctx);
  assert.deepEqual(first.map((r) => r.reused), [false]);
  const bytes = fs.readFileSync(first[0].stem);
  const mtime = fs.statSync(first[0].stem).mtimeMs;
  // nothing changed (a voice line, a retime): no stem is made again
  const again = buildArtifact(ctx);
  assert.deepEqual(again.map((r) => r.reused), [true]);
  assert.equal(fs.statSync(first[0].stem).mtimeMs, mtime);
  // --full makes it again, with the same bytes
  const full = buildArtifact(ctx, { full: true });
  assert.deepEqual(full.map((r) => r.reused), [false]);
  assert.deepEqual(fs.readFileSync(first[0].stem), bytes);
  // a window that changed is a new stem
  ctx.raw.beats = [{ label: 'Battle', src: 'A', in: 0.5, dur: 2 }];
  save(ctx.file, ctx.raw);
  assert.deepEqual(buildArtifact(ctx).map((r) => r.reused), [false]);
});
