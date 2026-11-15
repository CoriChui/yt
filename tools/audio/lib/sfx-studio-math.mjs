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

/**
 * Where a music cue sits in the preview, the rule of placeMusic (tools/roughcut/lib/music.mjs) over the preview's beat lengths.
 * cue: { from, to (null or missing: a sting, the track once from its in-point), in, fadeIn, fadeOut }; fileSec: the track's
 * length. Returns { startSec, durSec, fadeIn, fadeOut } in preview seconds, the fades held to half the length each.
 */
export function musicPlace(cue, beats, fileSec) {
  var last = beats[beats.length - 1];
  var end = last.pStart + last.pLen;
  var startSec = beats[cue.from - 1].pStart;
  var left = fileSec - (cue.in || 0);
  var to = cue.to === null || cue.to === undefined ? null : cue.to;
  var want = to ? beats[to - 1].pStart + beats[to - 1].pLen - startSec : left;
  var durSec = Math.min(want, left, end - startSec);
  return { startSec: startSec, durSec: durSec, fadeIn: Math.min(cue.fadeIn, durSec / 2), fadeOut: Math.min(cue.fadeOut, durSec / 2) };
}

/**
 * The Web Audio calls that play an envelope (musicEnvelope's points, in preview seconds) on a gain node, seen from preview time
 * nowP when the audio clock reads ctxNow. dbAtFn is music-duck's dbAt. Returns [{ fn, value, at }]: one setValueAtTime at the
 * level where playing starts, then one exponentialRampToValueAtTime per point still ahead (a ramp linear in dB, as the envelope
 * is). Values are linear gains, never 0: the envelope's lowest level is its floorDb.
 */
export function gainCalls(points, nowP, ctxNow, dbAtFn) {
  var lin = function (db) { return Math.pow(10, db / 20); };
  var from = Math.max(nowP, points.length ? points[0].t : nowP);
  var calls = [{ fn: 'setValueAtTime', value: lin(dbAtFn(points, from)), at: ctxNow + (from - nowP) }];
  for (var i = 0; i < points.length; i++) {
    if (points[i].t <= from + 1e-9) continue;
    calls.push({ fn: 'exponentialRampToValueAtTime', value: lin(points[i].db), at: ctxNow + (points[i].t - nowP) });
  }
  return calls;
}

/**
 * The lane row of each span [{ t0, t1 }] (timeline seconds), in the order given: by start time, each takes the first row that
 * is free by its start (a span that only touches the one before shares its row), so two that overlap are never on one row.
 */
export function laneRows(spans) {
  var order = spans.map(function (_, i) { return i; }).sort(function (a, b) { return spans[a].t0 - spans[b].t0 || a - b; });
  var ends = [];
  var rows = new Array(spans.length);
  for (var k = 0; k < order.length; k++) {
    var s = spans[order[k]];
    var row = 0;
    while (ends[row] !== undefined && ends[row] > s.t0 + 1e-6) row++;
    ends[row] = s.t1;
    rows[order[k]] = row;
  }
  return rows;
}

/** The decoded sources (cached) that no cue uses any more: [src], so the page can drop them. cues: [{ sound: { src } }]. */
export function staleSources(cached, cues) {
  var used = {};
  for (var i = 0; i < cues.length; i++) if (cues[i].sound && cues[i].sound.src) used[cues[i].sound.src] = true;
  return cached.filter(function (src) { return !used[src]; });
}

/**
 * True when a cue that was started at preview time p0 (the audio clock then at ctx0) is now more than limitSec away from the
 * video: where it should be (p0 plus the audio time since) against the video's own time.
 */
export function drifted(p0, ctx0, ctxNow, videoNow, limitSec) {
  return Math.abs(p0 + (ctxNow - ctx0) - videoNow) > limitSec;
}

/**
 * The effects budget per whole minute of the timeline, as the studio's budget strip shows it (the rule of minuteCounts in
 * sfx-budget.mjs, with the cap of each minute). cues: [{ at (seconds), meme?, qa? }]; a meme cue and one whose qa.allow waives
 * "sound-budget" (or "sound") are not counted. budget: { avgPerMin, maxInAnyMin, maxFirstMin }. Returns { effects, allowed,
 * minutes: [{ minute, effects, cap, over }] }: the first minute's cap is the smaller of maxFirstMin and maxInAnyMin.
 */
export function minuteBudget(cues, total, budget) {
  var counted = cues.filter(function (c) {
    if (c.meme !== undefined) return false;
    var allow = c.qa && Array.isArray(c.qa.allow) ? c.qa.allow : [];
    return allow.indexOf('sound-budget') < 0 && allow.indexOf('sound') < 0;
  });
  var n = Math.max(1, Math.ceil(total / 60 - 1e-9)), minutes = [];
  for (var m = 0; m < n; m++) {
    var k = counted.filter(function (c) { return c.at >= m * 60 && c.at < (m + 1) * 60; }).length;
    var cap = m === 0 ? Math.min(budget.maxFirstMin, budget.maxInAnyMin) : budget.maxInAnyMin;
    minutes.push({ minute: m, effects: k, cap: cap, over: k > cap });
  }
  return { effects: counted.length, allowed: Math.floor(budget.avgPerMin * Math.max(total, 60) / 60 + 1e-9), minutes: minutes };
}
