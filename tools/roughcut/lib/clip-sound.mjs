// The artifact's own sound under the voice (AGENTS.md: it plays low under the voice). One envelope for everything ducked
// (owner decision D4, 2026-11-14): the music's musicEnvelope over the voice's heard words, with the music's lead, attack,
// release and minPauseSec, no dynamic part, and the clip sound's own depth, audio.duckDb. The preview plays the curve
// (voiceMixArgs), and the timeline gets each ducked beat's sound baked with it (bakeClipSound), so both hear the same.
// A muted, ownSound, meme, placeholder or silent beat is left alone: 0 dB in the preview, its own sound on the timeline.

import { dbAt, musicEnvelope } from '../../audio/lib/music-duck.mjs';
import { musicSettings } from '../../audio/lib/music-library.mjs';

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
