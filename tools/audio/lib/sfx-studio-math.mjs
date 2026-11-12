// The sound studio's time and level math. Plain functions with no imports and no outside names: the page embeds
// them from their source (Function.prototype.toString), so the browser and the tests run the same code.
//
// beats: [{ tlStart, pStart, tlLen?, pLen? }], each beat's start on the timeline and in the preview video, seconds.

/** A timeline time as a time in the preview: the same offset into the same beat (the rule of toPreviewTime in sfx.mjs). */
export function previewTimeOf(t, beats) {
  var i = 0;
  while (i + 1 < beats.length && beats[i + 1].tlStart <= t + 1e-9) i++;
  return beats[i].pStart + (t - beats[i].tlStart);
}

/** A preview time as a timeline time: the inverse of previewTimeOf, held inside the beat when its length is known. */
export function timelineTimeOf(p, beats) {
  var i = 0;
  while (i + 1 < beats.length && beats[i + 1].pStart <= p + 1e-9) i++;
  var into = Math.max(0, p - beats[i].pStart);
  if (typeof beats[i].tlLen === 'number' && i + 1 < beats.length) into = Math.min(into, beats[i].tlLen);
  return beats[i].tlStart + into;
}

/**
 * The gain a cue plays at: turned down until its peak (file peak plus gain) is at the ceiling, never turned up (the rule of
 * limitCues). With no ceiling (no voice) or no known peak the gain is as written. Returns { gain, turnedDownDb }.
 */
export function limitedGainDb(peakDb, gainDb, ceilingDb) {
  if (ceilingDb === null || ceilingDb === undefined || typeof peakDb !== 'number' || !isFinite(peakDb)) return { gain: gainDb, turnedDownDb: 0 };
  var over = peakDb + gainDb - ceilingDb;
  if (!(over > 0)) return { gain: gainDb, turnedDownDb: 0 };
  return { gain: Math.round((gainDb - over) * 1000) / 1000, turnedDownDb: Math.round(over * 1000) / 1000 };
}

/**
 * When and how to start a cue's sound, seen from preview time nowP. startP: the preview second the cue starts; bufSec: the
 * sound's own length; rate: its playback rate (pitch); tailSec: the fade at its end. Returns null when it has already ended, else
 * { wait (seconds from now), offset and duration (in the sound's own seconds), playSec (seconds it sounds from now on),
 * fadeStart (seconds after its start here when the fade begins, below 0 inside the fade), fadeSec, startFactor (the gain's share
 * at its start here: 1, or less when it starts inside the fade) }.
 */
export function cueSchedule(startP, bufSec, rate, nowP, tailSec) {
  var total = bufSec / rate;
  var into = nowP - startP;
  if (into >= total - 1e-6) return null;
  var done = Math.max(0, into);
  var fade = Math.min(Math.max(0, tailSec), total);
  var left = total - done;
  var fadeStart = total - fade - done;
  return {
    wait: Math.max(0, -into),
    offset: done * rate,
    duration: bufSec - done * rate,
    playSec: left,
    fadeStart: fadeStart,
    fadeSec: fade,
    startFactor: fadeStart < 0 && fade > 0 ? left / fade : 1,
  };
}
