import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { outputProblem } from './args.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { RATE, artifactBindings, artifactSettings, assertArtifactSound, captureWindows, durationOf, ffArgs, number, powerLufs, readJson, resolveFile, runMedia, writeJson } from './artifact.mjs';

const rng = (seed) => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let n = Math.imul(seed ^ seed >>> 15, 1 | seed);
  n ^= n + Math.imul(n ^ n >>> 7, 61 | n);
  return ((n ^ n >>> 14) >>> 0) / 4294967296;
};

/** JSON events or a video-local process. The adapter receives one JSON request on stdin. */
export function eventsFor(ctx, settings, key, windows, durationSec) {
  const capture = settings.captures[key];
  if (capture.events) return readJson(resolveFile(ctx.root, capture.events));
  if (!Array.isArray(settings.adapter) || !settings.adapter.length || settings.adapter.some((s) => typeof s !== 'string')) throw new Error('artifact adapter must be an argv list');
  const [cmd, ...args] = settings.adapter;
  const r = spawnSync(cmd, args, { cwd: ctx.root, encoding: 'utf8', input: JSON.stringify({ root: ctx.root, key, capture, windows, durationSec, rate: RATE }), maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error(`artifact adapter ${key}: ${r.error?.message ?? r.stderr}`);
  try { return JSON.parse(r.stdout); } catch { throw new Error(`artifact adapter ${key}: stdout must be JSON`); }
}

function sampleLoader(root, soundSet) {
  const dir = fs.realpathSync(resolveFile(root, soundSet));
  const cache = new Map();
  return (name) => {
    if (typeof name !== 'string' || !name) throw new Error('each event needs a sound filename');
    const file = fs.realpathSync(path.resolve(dir, name));
    if (!file.startsWith(dir + path.sep)) throw new Error(`sound is outside soundSet: ${name}`);
    if (!cache.has(file)) {
      const r = runMedia('ffmpeg', [...ffArgs, '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-']);
      const b = r.stdout;
      const x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - b.length % 4));
      let peak = 0;
      for (const v of x) peak = Math.max(peak, Math.abs(v));
      if (!peak) throw new Error(`sound sample is silent: ${name}`);
      for (let i = 0; i < x.length; i++) x[i] *= 0.5 / peak;
      cache.set(file, x);
    }
    return cache.get(file);
  };
}

/** A deterministic source-time mix. Only supplied events and explicit distant samples make sound. */
export function mixArtifact({ durationSec, windows, events, farFire, levels = {}, gainDb = 0, seed = 7, load }) {
  if (!Array.isArray(events)) throw new Error('artifact events must be a JSON array');
  const frames = Math.ceil(durationSec * RATE);
  const samples = new Float32Array(frames * 2);
  const random = rng(seed);
  const log = [];
  const put = (e) => {
    const at = number(e.at, undefined, 'event at', 0, durationSec);
    const db = number(e.db, 0, 'event db', -120, 24) + number(levels[e.layer ?? 'events'], 0, 'layer level', -120, 24) + gainDb;
    const pan = number(e.pan, 0, 'event pan', -1, 1);
    const shift = number(e.pitchSpread, 0.05, 'event pitchSpread', 0, 0.5);
    if (!windows.some(([, b]) => at < b + 0.35)) return;
    const x = load(e.sound), pitch = 1 + (random() * 2 - 1) * shift;
    if (!windows.some(([a, b]) => at + x.length / pitch / RATE > a - 0.35 && at < b + 0.35)) return;
    const left = Math.cos((pan + 1) * Math.PI / 4) * 10 ** (db / 20);
    const right = Math.sin((pan + 1) * Math.PI / 4) * 10 ** (db / 20);
    const start = Math.round(at * RATE), len = Math.min(frames - start, Math.floor(x.length / pitch));
    for (let i = 0; i < len; i++) {
      const p = i * pitch, j = Math.floor(p), u = p - j;
      const v = x[j] * (1 - u) + (x[j + 1] ?? x[j]) * u;
      samples[(start + i) * 2] += v * left;
      samples[(start + i) * 2 + 1] += v * right;
    }
    log.push({ ...e, db, pan });
  };
  for (const e of events) put(e);
  if (farFire) {
    if (!Array.isArray(farFire.sounds) || !farFire.sounds.length) throw new Error('farFire.sounds needs weighted sound entries');
    const sounds = farFire.sounds.map((s) => typeof s === 'string' ? { sound: s } : s);
    const weights = sounds.map((s) => number(s.weight, 1, 'farFire weight', 0.0001, 1e6));
    const total = weights.reduce((a, b) => a + b, 0);
    const lo = number(farFire.gapSec?.[0], 0.25, 'farFire minimum gap', 0.02, 10);
    const hi = number(farFire.gapSec?.[1], 0.7, 'farFire maximum gap', lo, 10);
    for (const [a, b] of windows) {
      for (let t = Math.max(0, a - 0.5); t < b; t += lo + random() * (hi - lo)) {
        let choice = random() * total, i = 0;
        while (i < weights.length - 1 && (choice -= weights[i]) > 0) i++;
        put({ ...sounds[i], at: t, db: number(sounds[i].db, -18, 'farFire sound db', -120, 24) + number(farFire.db, 0, 'farFire db', -120, 24), pan: random() * 1.8 - 0.9, layer: 'distant', why: 'distant artifact layer', inferred: true, pitchSpread: 0.08 });
      }
    }
  }
  // Window edges get short tails. Unused source time stays silent, never a wind bed.
  for (let i = 0; i < frames; i++) {
    const t = i / RATE;
    let mask = 0;
    for (const [a, b] of windows) mask = Math.max(mask, Math.min(1, Math.max(0, (t - a + 0.35) / 0.25), Math.max(0, (b + 0.35 - t) / 0.25)));
    samples[i * 2] = Math.tanh(samples[i * 2]) * mask;
    samples[i * 2 + 1] = Math.tanh(samples[i * 2 + 1]) * mask;
  }
  return { samples, events: log.sort((a, b) => a.at - b.at) };
}

function writeStem(file, samples) {
  // PCM16 stereo RIFF, written in chunks so long captures do not need another full buffer.
  const bytes = samples.length * 2;
  if (bytes > 0xffffffff - 36) throw new Error('artifact stem exceeds the WAV size limit');
  const h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(bytes + 36, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 4, 28);
  h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(bytes, 40);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(`${file}.part`, 'w');
  try {
    fs.writeSync(fd, h);
    for (let a = 0; a < samples.length; a += 65536) {
      const b = Buffer.alloc(Math.min(65536, samples.length - a) * 2);
      for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[a + i])) * 32767), i * 2);
      fs.writeSync(fd, b);
    }
  } finally { fs.closeSync(fd); }
  fs.renameSync(`${file}.part`, file);
}

/** Name, size and mtime of every file in the sound set: a changed sample changes every stem's key. */
const soundSetSignature = (root, soundSet) => {
  const dir = fs.realpathSync(resolveFile(root, soundSet));
  return fs.readdirSync(dir).sort().map((n) => { const s = fs.statSync(path.join(dir, n)); return [n, s.size, s.mtimeMs]; });
};

/**
 * One stem per capture. A stem is reused when everything that makes it is the same (used windows, events, levels, gain, seed,
 * far fire, the sound set, the capture file, the beats that check it), so a voice change, a retime or a trim in another
 * capture rebuilds none. opts.full forces every stem. Each row says reused: true or false.
 */
export function buildArtifact(ctx, { full = false } = {}) {
  const settings = artifactSettings(ctx);
  if (!settings) throw new Error('set audio.artifact to the per-video config file');
  if (typeof settings.soundSet !== 'string') throw new Error('artifact config needs soundSet');
  const cut = readCut(ctx.raw, { config: ctx.config, root: ctx.root });
  const bindings = artifactBindings({ ...ctx, cut, settings });
  const load = sampleLoader(ctx.root, settings.soundSet);
  const built = [];
  for (const [key, c] of Object.entries(settings.captures)) {
    const windows = captureWindows(cut, bindings, key);
    if (!windows.length) continue;
    const durationSec = durationOf(resolveFile(ctx.root, c.file));
    if (windows.some(([a, b]) => a < 0 || b > durationSec + 1 / cut.fps)) throw new Error(`${key}: used window is outside the capture`);
    const boosts = settings.roundBoosts?.[c.round] ?? {};
    const levels = {};
    for (const layer of new Set([...Object.keys(settings.levels ?? {}), ...Object.keys(c.levels ?? {}), ...Object.keys(boosts)])) levels[layer] = number(settings.levels?.[layer], 0, 'layer level') + number(c.levels?.[layer], 0, 'capture layer level') + number(boosts[layer], 0, 'round boost');
    const events = eventsFor(ctx, settings, key, windows, durationSec);
    const gainDb = number(c.gainDb, 0, 'capture gain', -60, 24) + (settings.trims[key] ?? 0);
    const stem = path.join(settings.out, 'stems', `${key}.wav`);
    const keyFile = stem.replace(/\.wav$/, '.key');
    const cacheKey = crypto.createHash('sha1').update(JSON.stringify([windows, durationSec, events, levels, gainDb, c.seed ?? 7, c.farFire ?? settings.farFire ?? null, soundSetSignature(ctx.root, settings.soundSet), signature(resolveFile(ctx.root, c.file)), cut.beats.map((b) => bindings[b.src]?.capture === key ? [b.src, b.kind, b.inSec, b.durSec, b.gain ?? 0, b.mute ?? false, b.artifactSound ?? null, bindings[b.src].offsetSec] : null), settings.minLufs])).digest('hex');
    if (!full && fs.existsSync(stem) && fs.existsSync(keyFile) && fs.readFileSync(keyFile, 'utf8') === cacheKey) {
      built.push({ capture: key, stem, events: readJson(stem.replace(/\.wav$/, '.events.json')).length, windows: windows.length, reused: true });
      continue;
    }
    const result = mixArtifact({ durationSec, windows, events, farFire: c.farFire ?? settings.farFire, levels, gainDb, seed: number(c.seed, 7, 'capture seed', 0, 0xffffffff), load });
    // Check every used beat before publishing a stem, including overlapping shorter windows.
    const measure = (_file, start, duration, gain) => powerLufs(result.samples.subarray(Math.round(start * RATE) * 2, Math.round((start + duration) * RATE) * 2), 2) + gain;
    const relevant = { ...cut, beats: cut.beats.map((b) => bindings[b.src]?.capture === key ? { ...b, inSec: b.inSec + bindings[b.src].offsetSec, artifactSound: b.artifactSound ?? true } : { ...b, kind: 'placeholder', ownSound: false, artifactSound: undefined }) };
    assertArtifactSound(ctx, { cut: relevant, settings, measure });
    writeStem(stem, result.samples);
    writeJson(stem.replace(/\.wav$/, '.events.json'), result.events);
    fs.writeFileSync(keyFile, cacheKey);
    built.push({ capture: key, stem, events: result.events.length, windows: windows.length, reused: false });
  }
  return built;
}

const signature = (file) => {
  const s = fs.statSync(file);
  return [file, s.size, s.mtimeMs, s.ctimeMs];
};

export function wireArtifact(ctx) {
  const settings = artifactSettings(ctx);
  if (!settings) throw new Error('set audio.artifact to the per-video config file');
  const cut = readCut(ctx.raw, { config: ctx.config, root: ctx.root });
  const bindings = artifactBindings({ ...ctx, cut, settings });
  const stateFile = path.join(settings.out, 'wired.json');
  const state = fs.existsSync(stateFile) ? readJson(stateFile) : {};
  const raw = structuredClone(ctx.raw), jobs = new Map(), media = { ...cut.media };
  const active = new Set(Object.keys(settings.captures).filter((key) => captureWindows(cut, bindings, key).length));
  for (const [key, b] of Object.entries(bindings)) {
    if (!active.has(b.capture)) continue;
    const stem = path.join(settings.out, 'stems', `${b.capture}.wav`);
    const hash = crypto.createHash('sha256').update(JSON.stringify([signature(b.source), signature(stem), b.offsetSec])).digest('hex');
    const id = crypto.createHash('sha256').update(JSON.stringify(b)).digest('hex').slice(0, 16);
    const dest = path.join(settings.out, 'media', `${b.capture}-${id}${path.extname(b.source)}`);
    if (path.resolve(b.source) === dest || outputProblem(dest, ctx)) throw new Error('artifact output would overwrite a protected input');
    jobs.set(dest, { ...b, stem, hash, dest });
    media[key] = dest;
    raw.media[key] = dest;
  }
  let muxed = 0;
  for (const j of jobs.values()) {
    if (state[j.dest]?.hash === j.hash && fs.existsSync(j.dest)) continue;
    const durationSec = durationOf(j.source);
    if (durationOf(j.stem) + 0.05 < j.offsetSec + durationSec) throw new Error(`${j.capture}: stem ends before the media window`);
    fs.mkdirSync(path.dirname(j.dest), { recursive: true });
    const ext = path.extname(j.dest), part = j.dest.slice(0, -ext.length) + `.part${ext}`;
    try {
      runMedia('ffmpeg', [...ffArgs, '-y', '-i', j.source, '-ss', String(j.offsetSec), '-i', j.stem, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', String(durationSec), '-threads', '8', part]);
      fs.renameSync(part, j.dest);
    } finally { fs.rmSync(part, { force: true }); }
    state[j.dest] = { source: j.source, hash: j.hash, capture: j.capture, offsetSec: j.offsetSec };
    muxed++;
  }
  // Save origins before checking, so aliases stay resolvable even if a check fails.
  writeJson(stateFile, state);
  assertArtifactSound({ ...ctx, raw }, { cut: { ...cut, media }, settings });
  const backup = path.join(path.dirname(ctx.file), `${path.basename(ctx.file, '.json')}.before-artifact-sound.json`);
  if (!fs.existsSync(backup)) fs.copyFileSync(ctx.file, backup, fs.constants.COPYFILE_EXCL);
  writeJson(ctx.file, raw);
  return { muxed, repointed: Object.keys(raw.media).filter((key) => ctx.raw.media[key] !== raw.media[key]).length };
}
