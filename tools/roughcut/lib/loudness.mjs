// A small loudness reader on top of ffmpeg's ebur128 filter: the momentary loudness (400 ms window,
// LUFS) every 100 ms of a file, and from that one number per beat. `yt cut qa` uses it to find a
// step in loudness between neighbouring beats (lib/qa-guards.mjs).

import { spawnSync } from 'node:child_process';

// Below this the meter's absolute gate calls it silence.
const SILENCE_LUFS = -70;
// The momentary window is 400 ms long and looks back, so the first values after a cut still hold the beat before.
const METER_SEC = 0.4;

/** [{ t, m }] from ffmpeg's ebur128 log: t in seconds, m the momentary LUFS, null for silence. */
export function parseEbur128(log) {
  const out = [];
  for (const line of String(log).split('\n')) {
    const x = /\bt:\s*([\d.]+)\s+TARGET:\s*-?\d+\s*LUFS\s+M:\s*(-?[\d.]+|-?inf)/.exec(line);
    if (!x) continue;
    const m = Number(x[2]);
    out.push({ t: Number(x[1]), m: Number.isFinite(m) && m > SILENCE_LUFS ? m : null });
  }
  return out;
}

/** Reads the loudness of a file's first audio stream. A file with no audio gives []. */
export function readLoudness(file) {
  const r = spawnSync('ffmpeg', ['-nostdin', '-nostats', '-hide_banner', '-v', 'info', '-i', file, '-map', '0:a:0', '-vn', '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  if (r.status !== 0) {
    if (/does not contain any stream|Stream map '0:a:0' matches no streams/.test(String(r.stderr))) return [];
    throw new Error(`ffmpeg could not read the loudness of ${file}: ${String(r.stderr).trim().split('\n').slice(-2).join(' ')}`);
  }
  return parseEbur128(r.stderr);
}

/**
 * One loudness (LUFS, the energy mean of the momentary values) per beat, over the first `windowSec` of the
 * beat once the meter has caught up with the cut. beats: [{ start, end }] in seconds of the file. A beat with
 * no sound in its window gets null, and so has nothing to compare.
 */
export function beatLoudness(frames, beats, { windowSec = 3 } = {}) {
  return beats.map((b) => {
    const from = b.start + METER_SEC;
    const to = Math.min(b.end, b.start + windowSec);
    const vals = frames.filter((f) => f.t > from && f.t <= Math.max(to, from + 0.1) && f.m !== null).map((f) => f.m);
    if (!vals.length) return null;
    const energy = vals.reduce((a, v) => a + 10 ** (v / 10), 0) / vals.length;
    return Math.round(10 * Math.log10(energy) * 100) / 100;
  });
}

/**
 * The integrated loudness (LUFS, EBU R128) of the same frames: the momentary values are the standard's 400 ms blocks, gated
 * at -70 LUFS (parseEbur128) and then 10 LU under their mean. null for a file with no sound.
 */
export function integratedLufs(frames) {
  const mean = (xs) => 10 * Math.log10(xs.reduce((a, v) => a + 10 ** (v / 10), 0) / xs.length);
  const loud = frames.map((f) => f.m).filter((m) => m !== null);
  if (!loud.length) return null;
  const gate = mean(loud) - 10;
  return Math.round(mean(loud.filter((m) => m > gate)) * 10) / 10;
}

/** audio.masterGainDb, the gain on every sound of the long video's timeline. A Short is mixed on its own, so it has none. */
export const masterGain = (config) => (config?.short ? 0 : (config?.audio?.masterGainDb ?? 0));

/**
 * What the export will measure, from the preview's loudness and the master gain: { preview, gain, lufs, ok, text }, or null
 * with no sound. The master limiter only pulls peaks down, so the export can come out a little lower, never louder.
 */
export function predictMix(preview, config) {
  if (preview === null || preview === undefined) return null;
  const gain = masterGain(config);
  const { targetLufs, toleranceLu } = config.audio;
  const lufs = Math.round((preview + gain) * 10) / 10;
  const ok = Math.abs(lufs - targetLufs) <= toleranceLu + 1e-9;
  const want = Math.round((targetLufs - preview) * 10) / 10;
  const text = `mix: the preview measures ${preview.toFixed(1)} LUFS${gain ? `, ${gain > 0 ? '+' : ''}${gain} dB master gain makes ${lufs.toFixed(1)}` : ''} (target ${targetLufs} +/- ${toleranceLu})`;
  return { preview, gain, lufs, ok, text: ok || config.short ? text : `${text}; audio.masterGainDb ${want} in video.json would land on it` };
}
