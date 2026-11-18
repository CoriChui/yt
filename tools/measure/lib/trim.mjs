// Does the upload match the cut? An upload that is the cut with its end trimmed off (a shorter render, a faster fade-out)
// still lines up beat by beat before the trim, so those beats can be read. Anything else (longer than the cut, a big
// difference) does not: the beats may not line up and no findings are noted.
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs';

/** The upload and the cut are the same length when they differ by no more than this (seconds). */
export const MATCH_SEC = 1;
/** A trim point set by hand may differ from the upload's length by this much: the music fade and rounding (seconds). */
export const TRIM_SLOP_SEC = 2;
/** A tail trim may take off at most this share of the cut; more than that is not a trimmed end. */
export const MAX_TRIM_FRACTION = 0.2;

/**
 * kind 'match' (same length within MATCH_SEC), 'trimmed' (the upload is the cut with its tail missing: trimmedEndAt is the
 * timeline second where the upload stops, from `explicit` (shipped.json) or else the upload's own length) or 'mismatch'
 * (with `why`, in words).
 */
export function judgeTrim({ durationSec, cutSec, explicit = null }) {
  if (!Number.isFinite(durationSec) || !Number.isFinite(cutSec) || cutSec <= 0) return { kind: 'mismatch', why: 'the length of the upload or of the cut is unknown' };
  if (Math.abs(durationSec - cutSec) <= MATCH_SEC) return { kind: 'match' };
  if (durationSec > cutSec) return { kind: 'mismatch', why: `the upload is longer than the cut (${fmtTimeline(durationSec)} against ${fmtTimeline(cutSec)}), so it is not a trimmed end` };
  const missing = cutSec - durationSec;
  if (missing > MAX_TRIM_FRACTION * cutSec) return { kind: 'mismatch', why: `the upload is ${fmtTimeline(missing)} shorter than the cut, more than ${MAX_TRIM_FRACTION * 100}% of it, so it is not a clean tail trim` };
  if (explicit === null || explicit === undefined) return { kind: 'trimmed', trimmedEndAt: durationSec, source: 'auto' };
  if (!Number.isFinite(explicit) || explicit <= 0 || explicit >= cutSec) return { kind: 'mismatch', why: `trimmedEndAt ${explicit} is not inside the cut (0 to ${cutSec.toFixed(1)} s)` };
  if (Math.abs(explicit - durationSec) > TRIM_SLOP_SEC) return { kind: 'mismatch', why: `trimmedEndAt ${explicit} s is more than ${TRIM_SLOP_SEC} s from the upload's length (${durationSec} s), so the trim does not explain the difference` };
  return { kind: 'trimmed', trimmedEndAt: explicit, source: 'shipped.json' };
}

/** The beats (1-based) that do not end before the trim point: cut off or removed, so not in the upload. */
export function beatsNotInUpload(read, trimmedEndAt) {
  return timelineStarts(read)
    .map((s, i) => ({ beat: i + 1, start: s.start, end: s.end }))
    .filter((b) => b.end > trimmedEndAt + 0.05);
}
