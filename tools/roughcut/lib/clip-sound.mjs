// The artifact's own sound under the voice (AGENTS.md: it plays low under the voice). One envelope for everything ducked
// (owner decision D4, 2026-11-14): the music's musicEnvelope over the voice's heard words, with the music's lead, attack,
// release and minPauseSec, no dynamic part, and the clip sound's own depth, audio.duckDb. The preview plays the curve
// (voiceMixArgs), and the timeline gets each ducked beat's sound baked with it (bakeClipSound), so both hear the same.
// A muted, ownSound, meme, placeholder or silent beat is left alone: 0 dB in the preview, its own sound on the timeline.
// A beat's own gain, fadeIn and fadeOut come on top, with or without a voice, on an ownSound beat too.
// A Short's render is silent, so an unmuted ownSound beat of a Short plays its own file's sound (playsOwnFile).

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { dbAt, envelopeVolume, musicEnvelope } from '../../audio/lib/music-duck.mjs';
import { musicSettings } from '../../audio/lib/music-library.mjs';
import { capThreads } from '../../core/lib/ffthreads.mjs';
import { atempo } from './retime.mjs';

/** audio.clipSound.enabled: on unless a video turns it off. */
export const clipSoundOn = (config) => config?.audio?.clipSound?.enabled !== false;

/** The duck for the clip sound: the music's timing, the depth audio.duckDb. */
export const clipDuck = (config) => ({ ...musicSettings(config).duck, depthDb: config?.audio?.duckDb ?? -12 });

/** The clip sound's curve over a cut totalSec long: [{ t, db }], 0 dB away from speech ([{ start, end }], seconds). */
export const clipEnvelope = (speech, totalSec, duck) =>
  musicEnvelope({ startSec: 0, durSec: totalSec, gain: 0, fadeIn: 0, fadeOut: 0, underVoice: true }, speech ?? [], duck);

/** The curve between start and end, in the span's own time (0 at start). */
export function pointsIn(points, start, end) {
  const out = [{ t: 0, db: dbAt(points, start) }];
  for (const p of points) if (p.t > start && p.t < end) out.push({ t: p.t - start, db: p.db });
  out.push({ t: end - start, db: dbAt(points, end) });
  return out.map((p) => ({ t: Math.round(p.t * 1e6) / 1e6, db: Math.round(p.db * 1e6) / 1e6 }));
}

/** True when a beat sets a level or a fade for its own sound and has one to shape. */
export const shapedBeat = (b) => b.kind === 'clip' && !b.placeholder && !b.mute && b.meme === undefined && Boolean(b.gain || b.fadeIn || b.fadeOut);

/** A beat's gain and fades over its len seconds, in its own time: 0 dB flat when it sets none. */
export function shapePoints(b, len, duck) {
  if (!shapedBeat(b)) return [{ t: 0, db: 0 }, { t: len, db: 0 }];
  return musicEnvelope({ startSec: 0, durSec: len, gain: b.gain ?? 0, fadeIn: b.fadeIn ?? 0, fadeOut: b.fadeOut ?? 0, underVoice: true }, [], { ...duck, floorDb: Math.min(duck.floorDb, b.gain ?? 0) });
}

/** Two curves over the same time, added. Both are straight lines in dB between points, so the sum bends only at their points. */
export function addCurves(a, b) {
  const times = [...new Set([...a, ...b].map((p) => p.t))].sort((x, y) => x - y);
  return times.map((t) => ({ t, db: Math.round((dbAt(a, t) + dbAt(b, t)) * 1e6) / 1e6 }));
}

/** The gain and fades of every beat over the whole cut, or null when no beat sets any. spans: each beat's { start, end } seconds. */
export function shapeCurve(beats, spans, duck) {
  if (!beats.some(shapedBeat)) return null;
  return spans.flatMap((s, i) => shapePoints(beats[i], s.end - s.start, duck).map((p) => ({ t: Math.round((s.start + p.t) * 1e6) / 1e6, db: p.db })));
}

/**
 * True when a beat whose picture is a silent render (a Short's, a storyboard draft's) still plays its own file's sound: an
 * ownSound beat that is not muted. A music cue that already plays the beat's own file over it is its sound, so it is not played twice.
 */
export function playsOwnFile(cut, i) {
  const b = cut.beats[i];
  if (b.kind !== 'clip' || b.placeholder || !b.ownSound || b.mute || b.meme !== undefined) return false;
  return !(cut.music ?? []).some((c) => c.src === b.src && c.from <= i + 1 && i + 1 <= (c.to ?? c.from));
}

/**
 * The indexes of the beats whose own sound is ducked: a clip (not a slate) that is not muted, not ownSound and not a meme
 * (memeBeatGains already holds it under the voice), that has sound (hasSound(i)), and where the curve dips below 0 dB
 * anywhere in its span, ramps included. spans: [{ start, end }] seconds on the same clock as the points.
 */
export function duckedBeats(beats, spans, points, hasSound = () => true) {
  const out = [];
  beats.forEach((b, i) => {
    if (b.kind !== 'clip' || b.placeholder || b.mute || b.ownSound || b.meme !== undefined || !hasSound(i)) return;
    const low = Math.min(...pointsIn(points, spans[i].start, spans[i].end).map((p) => p.db));
    if (low < -1e-6) out.push(i);
  });
  return out;
}

/** The curve for the whole cut as the preview plays it: the envelope on ducked beats, 0 dB on every other beat. */
export function maskedPoints(points, spans, ducked) {
  const set = new Set(ducked);
  const out = [];
  spans.forEach((s, i) => {
    const inner = set.has(i) ? pointsIn(points, s.start, s.end) : [{ t: 0, db: 0 }, { t: s.end - s.start, db: 0 }];
    for (const p of inner) out.push({ t: Math.round((s.start + p.t) * 1e6) / 1e6, db: p.db });
  });
  return out;
}

/**
 * One beat's sound as it plays on the timeline, baked with its curve for Resolve: file from inSec for durSec (timeline seconds, at speed), points in
 * the beat's own time. Written once to <outDir>/<file name>-<hash>.wav (48 kHz stereo 24-bit, exactly durSec long), the
 * hash over the file's path, size and time stamp, the in-point, the length and the points; an existing file is reused.
 * where names the beat and its timeline time for the error when ffmpeg cannot read the file. Returns { file, rendered }.
 */
export function bakeClipSound({ file, inSec, durSec, speed = 1, points, outDir, where }) {
  let st;
  try {
    st = fs.statSync(file);
  } catch (e) {
    throw new Error(`${where}: its clip sound could not be read: ${e.message}`);
  }
  const hash = crypto.createHash('sha1').update(JSON.stringify([path.resolve(file), st.size, st.mtimeMs, inSec, durSec, ...(speed === 1 ? [] : [speed]), points])).digest('hex').slice(0, 16);
  const out = path.join(outDir, `${path.basename(file, path.extname(file))}-${hash}.wav`);
  if (fs.existsSync(out)) return { file: out, rendered: false };
  fs.mkdirSync(outDir, { recursive: true });
  const part = `${out}.part.wav`;
  const samples = Math.round(durSec * 48000);
  // the curve's clock starts at the beat's first sample, whatever time stamps the source carries
  const chain = `asetpts=PTS-STARTPTS,${speed === 1 ? '' : `${atempo(speed)},`}aresample=48000,aformat=channel_layouts=stereo,${envelopeVolume(points, 0)},apad,atrim=end_sample=${samples}`;
  const r = spawnSync('ffmpeg', capThreads(['-v', 'error', '-y', '-ss', String(inSec), '-t', String(durSec * speed), '-i', file, '-vn', '-af', chain, '-c:a', 'pcm_s24le', '-ar', '48000', '-ac', '2', part]), { encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    fs.rmSync(part, { force: true });
    throw new Error(`${where}: its clip sound could not be read: ${(r.stderr || String(r.error)).trim().split('\n').slice(-3).join(' ')}`);
  }
  fs.renameSync(part, out);
  return { file: out, rendered: true };
}
