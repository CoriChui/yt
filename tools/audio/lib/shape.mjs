// yt audio shape: tempo, pace and intonation lift, one piece of the reading at a time, with Praat (parselmouth).
// This file is the pure part (limits, the plan, where the lines land after a speed change) and the call to Python.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expandHome } from '../../core/lib/project.mjs';

const round3 = (x) => Math.round(x * 1000) / 1000;
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'py', 'shape.py');
/** Seconds kept clear of the next piece's first sample when a slowed piece runs into the silence after it. */
export const KEEP_CLEAR = 0.05;

/**
 * The settings checked against the config's limits. cfg: audio.shape. pace: { "<line n>": speed } or null. Throws an Error
 * naming the limit and quoting the config's why. A line's speed is tempo times its pace.
 */
export function checkShape({ tempo, lift, pace }, cfg) {
  const why = cfg.why ?? {};
  const num = (v, name) => { if (!Number.isFinite(v)) throw new Error(`${name} must be a number, got ${v}`); };
  num(tempo, 'tempo');
  num(lift, 'lift');
  if (tempo < cfg.tempoMin || tempo > cfg.tempoMax) throw new Error(`tempo ${tempo} is outside ${cfg.tempoMin} to ${cfg.tempoMax}: ${why.tempo ?? 'set in config audio.shape'}`);
  if (lift < 1 || lift > cfg.liftMax) throw new Error(`lift ${lift} is outside 1 to ${cfg.liftMax}: ${why.lift ?? 'set in config audio.shape'}`);
  for (const [n, p] of Object.entries(pace ?? {})) {
    num(p, `pace for line ${n}`);
    const speed = tempo * p;
    if (speed < cfg.tempoMin || speed > cfg.tempoMax) throw new Error(`line ${n} would run at ${round3(speed)} (tempo ${tempo} times pace ${p}), outside ${cfg.tempoMin} to ${cfg.tempoMax}: ${why.tempo ?? 'set in config audio.shape'}`);
  }
}

/** pace.json: { "<line n>": factor }; a factor above 1 speeds that line up, below 1 slows it, on top of the tempo. */
export function parsePace(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('a pace file is { "<line n>": factor }');
  const out = {};
  for (const [k, v] of Object.entries(json)) if (!k.startsWith('_')) out[k] = v;
  return out;
}

/**
 * The plan for the Python side. positions: { lines, pieces } (lib/lines.mjs). total: seconds in the file. Every piece gets
 * its own region [start, limit): its own audio, plus the silence after it up to KEEP_CLEAR before the next piece, which a
 * slowed piece may use. Each line's speed is tempo * pace[n]. points: the duration tier of the piece, [seconds from the
 * piece start, relative duration (1 / speed)], one flat stretch per line. Pieces whose lines all run at speed 1, with no
 * lift, are left out: they are not touched.
 */
export function shapePlan(positions, { tempo, lift, pace = {} }, total) {
  const byN = new Map(positions.lines.map((l) => [l.n, l]));
  const pieces = [];
  positions.pieces.forEach((p, k) => {
    const lines = p.lines.map((n) => byN.get(n)).filter(Boolean).map((l) => ({ n: l.n, a: round3(Math.max(0, l.start - p.start)), b: round3(Math.min(p.end, l.end) - p.start), speed: round3(tempo * (pace[l.n] ?? pace[String(l.n)] ?? 1)) }));
    if (!lines.length) return;
    if (lift === 1 && lines.every((l) => l.speed === 1)) return;
    const next = positions.pieces[k + 1];
    const limit = Math.max(p.end, Math.min(total, next ? next.start - KEEP_CLEAR : total));
    const points = [];
    const add = (t, d) => { if (!points.length || t > points[points.length - 1][0]) points.push([t, d]); };
    add(0, 1 / lines[0].speed);
    for (const l of lines) { add(l.a, 1 / l.speed); add(l.b, 1 / l.speed); }
    add(p.end - p.start, 1 / lines[lines.length - 1].speed);
    pieces.push({ index: k, start: p.start, end: p.end, limit: round3(limit), lines, points: points.map(([a, d]) => [round3(a), d]) });
  });
  return { tempo, lift, pieces };
}

/** Seconds of the shaped piece at original time t (seconds from the piece start): the duration tier integrated. */
export function warp(points, t) {
  let out = 0;
  let prev = points[0];
  if (t <= prev[0]) return t * prev[1];
  out = prev[0] * prev[1];
  for (let i = 1; i < points.length; i++) {
    const cur = points[i];
    if (t <= cur[0]) {
      const f = (t - prev[0]) / (cur[0] - prev[0] || 1);
      return out + (t - prev[0]) * (prev[1] + (cur[1] - prev[1]) * f / 2);
    }
    out += (cur[0] - prev[0]) * (prev[1] + cur[1]) / 2;
    prev = cur;
  }
  return out + (t - prev[0]) * prev[1];
}

/**
 * Where the lines are after shaping: a shaped piece keeps its start; its lines and its end move by the warp, never past the
 * piece's limit. `done`: piece indexes Python shaped (a piece it could not track is unchanged). Returns positions.
 */
export function shapedPositions(positions, plan, done) {
  const lines = positions.lines.map((l) => ({ ...l }));
  const pieces = positions.pieces.map((p) => ({ ...p }));
  for (const sp of plan.pieces) {
    if (!done.includes(sp.index)) continue;
    const cap = sp.limit - sp.start;
    const to = (t) => round3(sp.start + Math.min(cap, warp(sp.points, t)));
    for (const l of sp.lines) {
      const line = lines.find((x) => x.n === l.n);
      line.start = to(l.a);
      line.end = to(l.b);
    }
    pieces[sp.index].end = to(sp.end - sp.start);
  }
  return { lines, pieces };
}

/** Pythons to try for parselmouth, nearest wish first. */
export function shapePythons(config) {
  const out = [];
  if (config.audio?.shape?.python) out.push(expandHome(config.audio.shape.python));
  if (config.voice?.booth?.guidePython) out.push(expandHome(config.voice.booth.guidePython));
  out.push('python3');
  return [...new Set(out)];
}

export const canShape = (py) => spawnSync(py, ['-I', '-c', 'import parselmouth, numpy'], { stdio: 'ignore', timeout: 30000 }).status === 0;

/** The first Python that has parselmouth, or null. */
export const findShapePython = (config, can = canShape) => shapePythons(config).find((py) => can(py)) ?? null;

/** Runs the Python side. Returns { shaped: [piece index], skipped: [{ piece, why }], pitch_range_hz }. Throws with Python's last lines on failure. */
export function runShape(python, plan, input, out) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-shape-'));
  try {
    const planFile = path.join(tmp, 'plan.json');
    fs.writeFileSync(planFile, JSON.stringify(plan));
    const r = spawnSync(python, ['-I', '-B', SCRIPT, planFile, input, out], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.error) throw new Error(`could not run ${python}: ${r.error.message}`);
    if (r.status !== 0) throw new Error(`shape.py failed:\n${String(r.stderr).trim().split('\n').slice(-6).join('\n')}`);
    return JSON.parse(String(r.stdout).trim().split('\n').pop());
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
