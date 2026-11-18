// The artifact's own sound under the voice (AGENTS.md: it plays low under the voice). One envelope for everything ducked
// (owner decision D4, 2026-11-14): the music's musicEnvelope over the voice's heard words, with the music's lead, attack,
// release and minPauseSec, no dynamic part, and the clip sound's own depth, audio.duckDb. The preview plays the curve
// (voiceMixArgs), and the timeline gets each ducked beat's sound baked with it (bakeClipSound), so both hear the same.
// A muted, ownSound, meme, placeholder or silent beat is left alone: 0 dB in the preview, its own sound on the timeline.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { dbAt, envelopeExpr, musicEnvelope } from '../../audio/lib/music-duck.mjs';
import { musicSettings } from '../../audio/lib/music-library.mjs';
import { capThreads } from '../../core/lib/ffthreads.mjs';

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
 * One beat's sound as it plays on the timeline, baked with its curve for Resolve: file from inSec for durSec, points in
 * the beat's own time. Written once to <outDir>/<file name>-<hash>.wav (48 kHz stereo 24-bit, exactly durSec long), the
 * hash over the file's path, size and time stamp, the in-point, the length and the points; an existing file is reused.
 * where names the beat and its timeline time for the error when ffmpeg cannot read the file. Returns { file, rendered }.
 */
export function bakeClipSound({ file, inSec, durSec, points, outDir, where }) {
  let st;
  try {
    st = fs.statSync(file);
  } catch (e) {
    throw new Error(`${where}: its clip sound could not be read: ${e.message}`);
  }
  const hash = crypto.createHash('sha1').update(JSON.stringify([path.resolve(file), st.size, st.mtimeMs, inSec, durSec, points])).digest('hex').slice(0, 16);
  const out = path.join(outDir, `${path.basename(file, path.extname(file))}-${hash}.wav`);
  if (fs.existsSync(out)) return { file: out, rendered: false };
  fs.mkdirSync(outDir, { recursive: true });
  const part = `${out}.part.wav`;
  const samples = Math.round(durSec * 48000);
  // the curve's clock starts at the beat's first sample, whatever time stamps the source carries
  const chain = `asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=eval=frame:volume='${envelopeExpr(points, 0)}',apad,atrim=end_sample=${samples}`;
  const r = spawnSync('ffmpeg', capThreads(['-v', 'error', '-y', '-ss', String(inSec), '-t', String(durSec), '-i', file, '-vn', '-af', chain, '-c:a', 'pcm_s24le', '-ar', '48000', '-ac', '2', part]), { encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    fs.rmSync(part, { force: true });
    throw new Error(`${where}: its clip sound could not be read: ${(r.stderr || String(r.error)).trim().split('\n').slice(-3).join(' ')}`);
  }
  fs.renameSync(part, out);
  return { file: out, rendered: true };
}
