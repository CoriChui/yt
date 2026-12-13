// Artifact sound stays on the capture's source clock. Game rules belong to the video's adapter.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { expandHome } from '../../core/lib/project.mjs';
import { outputProblem } from './args.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs';

export const RATE = 48000;
export const MIN_LUFS = -50;
export const resolveFile = (root, file) => path.resolve(root, expandHome(file));
export const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
export function writeJson(file, value) {
  const text = JSON.stringify(value, null, 2) + '\n';
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.part`, text);
  fs.renameSync(`${file}.part`, file);
}

export function number(value, fallback, name, min = -120, max = 120) {
  const n = value === undefined ? fallback : value;
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${name} must be a number from ${min} to ${max}`);
  return n;
}

export function artifactSettings({ root, config }) {
  if (!config.audio?.artifact) return null;
  const file = resolveFile(root, config.audio.artifact);
  const spec = readJson(file);
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error(`${file}: expected an object`);
  if (!spec.captures || !Object.keys(spec.captures).length) throw new Error(`${file}: captures is required`);
  for (const [key, c] of Object.entries(spec.captures)) {
    if (!/^[A-Za-z0-9_-]+$/.test(key) || !c || typeof c.file !== 'string' || !c.file) throw new Error(`${file}: capture ${key} needs a safe key and file`);
    if (!c.events && !spec.adapter) throw new Error(`${file}: capture ${key} needs events or an adapter`);
  }
  const trims = typeof spec.trims === 'string' ? readJson(resolveFile(root, spec.trims)) : spec.trims ?? {};
  for (const [key, db] of Object.entries(trims)) number(db, 0, `trim ${key}`, -60, 24);
  const out = path.resolve(root, config.paths.output, 'audio', 'artifact');
  const bad = outputProblem(out, { root, config });
  if (bad) throw new Error(bad);
  return { ...spec, trims, file, out, minLufs: number(spec.minLufs, MIN_LUFS, 'minLufs', -60, -30) };
}

export function silentOnPurpose(value) {
  return !!value && typeof value === 'object' && typeof value.silent === 'string' && !!value.silent.trim();
}

/** The cut's bindings, including aliases of the same original or already wired file. */
export function artifactBindings({ root, cut, settings }) {
  if (!settings) return {};
  const stateFile = path.join(settings.out, 'wired.json');
  const state = fs.existsSync(stateFile) ? readJson(stateFile) : {};
  const original = (file) => state[file]?.source ?? file;
  const bindings = {};
  const add = (key, binding) => {
    if (!cut.media[key]) return;
    const c = settings.captures[binding.capture];
    if (!c) throw new Error(`artifact binding ${key}: unknown capture ${binding.capture}`);
    const offsetSec = number(binding.offsetSec, 0, `binding ${key} offsetSec`, 0, 86400);
    const source = binding.file ? resolveFile(root, binding.file) : key === binding.capture ? resolveFile(root, c.file) : original(cut.media[key]);
    bindings[key] = { capture: binding.capture, offsetSec, source };
  };
  for (const key of Object.keys(settings.captures)) add(key, { capture: key });
  for (const [key, b] of Object.entries(settings.bindings ?? {})) add(key, b);
  // A second media id for the same capture must get the same source-time stem.
  for (const [key, file] of Object.entries(cut.media)) {
    if (bindings[key]) continue;
    const source = original(file);
    const found = Object.values(bindings).find((b) => b.source === source);
    if (found) bindings[key] = { ...found };
    else {
      const capture = Object.keys(settings.captures).find((k) => resolveFile(root, settings.captures[k].file) === source);
      if (capture) bindings[key] = { capture, offsetSec: 0, source };
    }
  }
  return bindings;
}

export function mergeWindows(windows) {
  const out = [];
  for (const [a, b] of windows.slice().sort((x, y) => x[0] - y[0])) {
    if (out.length && a <= out.at(-1)[1]) out.at(-1)[1] = Math.max(b, out.at(-1)[1]);
    else out.push([a, b]);
  }
  return out;
}

/** durSec is source duration. Speed changes timeline length, never this source window. */
export function captureWindows(cut, bindings, capture) {
  return mergeWindows(cut.beats.flatMap((b) => {
    const bind = bindings[b.src];
    return bind?.capture === capture && !silentOnPurpose(b.artifactSound) ? [[b.inSec + bind.offsetSec, b.inSec + bind.offsetSec + b.durSec]] : [];
  }));
}

export function runMedia(cmd, args, opts = {}) {
  const utility = cmd === 'ffmpeg' && process.platform === 'darwin';
  const r = spawnSync(utility ? 'taskpolicy' : cmd, utility ? ['-c', 'utility', cmd, ...args] : args, { maxBuffer: 256 * 1024 * 1024, ...opts });
  if (r.error || r.status !== 0) throw new Error(`${cmd}: ${r.error?.message ?? String(r.stderr).trim().split('\n').slice(-4).join(' ')}`);
  return r;
}
export const ffArgs = ['-nostdin', '-v', 'error', '-threads', '8', '-filter_threads', '1', '-filter_complex_threads', '1'];
export function durationOf(file) {
  const r = runMedia('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return number(Number(r.stdout.trim()), 0, `duration of ${file}`, 0.00001, 86400);
}

/** Ungated BS.1770 mean power. Silence participates in the mean, including short windows. */
export function powerLufs(samples, channels = 1) {
  if (!samples.length) return -Infinity;
  let power = 0;
  // BS.1770 K-weighting at 48 kHz: high shelf, then high pass.
  const stages = [
    [[1.53512485958697, -2.69169618940638, 1.19839281085285], [-1.69065929318241, 0.73248077421585]],
    [[1, -2, 1], [-1.99004745483398, 0.99007225036621]],
  ];
  for (let ch = 0; ch < channels; ch++) {
    const state = stages.map(() => [0, 0, 0, 0]);
    for (let i = ch; i < samples.length; i += channels) {
      let x = samples[i];
      for (let j = 0; j < stages.length; j++) {
        const [b, a] = stages[j], s = state[j];
        const y = b[0] * x + b[1] * s[0] + b[2] * s[1] - a[0] * s[2] - a[1] * s[3];
        s[1] = s[0]; s[0] = x; s[3] = s[2]; s[2] = y;
        x = y;
      }
      power += x * x;
    }
  }
  return power > 0 ? -0.691 + 10 * Math.log10(power / (samples.length / channels)) : -Infinity;
}

/** Decode only the used source window. No audio, decode errors and short reads all fail closed. */
export function measureArtifactWindow(file, start, duration, gainDb = 0) {
  const r = runMedia('ffmpeg', [...ffArgs, '-ss', String(start), '-i', file, '-t', String(duration), '-map', '0:a:0', '-vn', '-ac', '2', '-ar', String(RATE), '-f', 'f32le', '-']);
  const bytes = r.stdout;
  const samples = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length - bytes.length % 4));
  if (samples.length / 2 < Math.round(duration * RATE) - RATE * 0.05) throw new Error('audio ends before the used window ends');
  return powerLufs(samples, 2) + gainDb;
}

export function artifactRows(ctx, { cut = readCut(ctx.raw, { config: ctx.config, root: ctx.root }), settings = artifactSettings(ctx), measure = measureArtifactWindow } = {}) {
  const bindings = artifactBindings({ ...ctx, cut, settings });
  const starts = timelineStarts(cut);
  const cache = new Map();
  return cut.beats.flatMap((b, i) => {
    if (b.kind !== 'clip' || silentOnPurpose(b.artifactSound) || !(bindings[b.src] || b.artifactSound === true || (b.ownSound && !b.mute))) return [];
    let lufs = -Infinity, error = null;
    try {
      if (b.mute) throw new Error('is required but this beat is muted');
      const args = [cut.media[b.src], b.inSec, b.durSec, b.gain ?? 0];
      const key = JSON.stringify(args);
      if (!cache.has(key)) cache.set(key, measure(...args));
      lufs = cache.get(key);
      if (!Number.isFinite(lufs) && lufs !== -Infinity) throw new Error('unreadable loudness');
    } catch (e) { error = e.message; }
    const minLufs = settings?.minLufs ?? MIN_LUFS;
    return [{ beat: i + 1, label: b.label, t: starts[i].start, src: b.src, inSec: b.inSec, durSec: b.durSec, lufs: Number.isFinite(lufs) ? lufs : null, minLufs, ok: !error && lufs >= minLufs, error }];
  });
}

export function artifactFlags(rows) {
  return rows.filter((r) => !r.ok).map((r) => ({ beat: r.beat, t: r.t, rule: 'artifact-silent', severity: 'error', evidence: `${r.src}: artifact sound ${r.error ?? (r.lufs === null ? 'is digitally silent' : `measures ${r.lufs.toFixed(1)} LUFS`)} over the used window (minimum ${r.minLufs} LUFS); rebuild its sound or mark artifactSound.silent with a reason` }));
}

export function assertArtifactSound(ctx, opts) {
  const flags = artifactFlags(artifactRows(ctx, opts));
  if (flags.length) throw new Error(`artifact sound failed:\n${flags.map((f) => `  beat ${f.beat} at ${fmtTimeline(f.t)}: ${f.evidence}`).join('\n')}`);
}
