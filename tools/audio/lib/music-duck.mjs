// The music envelope: one level curve per music cue, made from the voice's word times. The preview's ffmpeg chain, the
// sound studio's page and the Resolve keyframes all take their level from here, so they agree. Plain functions with no
// imports and no outside names: the page embeds them from their source (Function.prototype.toString), so the browser and
// the tests run the same code.
//
// A curve is a list of points { t, db } on the timeline, in seconds. Every ramp between two points is linear in dB.

/** Speech intervals [{ start, end }] sorted, with any two closer than minPauseSec joined into one. */
export function mergeSpeech(intervals, minPauseSec) {
  var list = [];
  for (var i = 0; i < intervals.length; i++) list.push({ start: intervals[i].start, end: intervals[i].end });
  list.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
  var out = [];
  for (var k = 0; k < list.length; k++) {
    var last = out[out.length - 1];
    if (last && list[k].start - last.end < minPauseSec) last.end = Math.max(last.end, list[k].end);
    else out.push(list[k]);
  }
  return out;
}

/** The level in dB at time t: linear in dB between points; before the first and after the last point, that point's level. */
export function dbAt(points, t) {
  if (!points.length) return 0;
  if (t <= points[0].t) return points[0].db;
  for (var i = 1; i < points.length; i++) {
    if (t <= points[i].t) {
      var dt = points[i].t - points[i - 1].t;
      if (!(dt > 0)) return points[i].db;
      return points[i - 1].db + ((points[i].db - points[i - 1].db) * (t - points[i - 1].t)) / dt;
    }
  }
  return points[points.length - 1].db;
}

/**
 * The curve of one cue: { startSec, durSec, gain, fadeIn, fadeOut, underVoice, dynamic, beats } (timeline seconds, dB),
 * speech as [{ start, end }] on the timeline, duck as { depthDb, leadSec, attackSec, releaseSec, minPauseSec, floorDb },
 * dyn as { dropBeforeSec, returnAfterSec, explainExtraDb }. Returns sorted points, the first at startSec and the last at
 * startSec + durSec.
 * The fades run from floorDb to the gain and back. Under speech the level is gain + depthDb (underVoice) or floorDb
 * (without it). A down ramp ends at the speech's first word minus leadSec, an up ramp starts at its last word's end. Where
 * a ramp and a fade meet, the lower level wins at every point.
 * Dynamic music: when cue.dynamic is true and dyn is given, three more curves follow the beats the cue plays under
 * (cue.beats: [{ start, end, ownSound, peak, shows }], timeline seconds): the music is at floorDb under a beat with
 * ownSound; at floorDb from dyn.dropBeforeSec before a beat with a peak starts until dyn.returnAfterSec after it starts
 * (only the peak kinds in dyn.dropOn when it is set, every kind without it);
 * and dyn.explainExtraDb deeper under the speech of a beat that shows "explain". Elsewhere nothing changes.
 */
export function musicEnvelope(cue, speech, duck, dyn) {
  var dur = cue.durSec;
  var floor = duck.floorDb;
  var gain = cue.gain;
  var atk = Math.max(0.001, duck.attackSec);
  var rel = Math.max(0.001, duck.releaseSec);
  var lead = Math.max(0, duck.leadSec || 0);
  var under = cue.underVoice ? Math.max(floor, gain + duck.depthDb) : floor;
  var fi = Math.max(0, Math.min(cue.fadeIn, dur));
  var fo = Math.max(0, Math.min(cue.fadeOut, dur));
  // fades longer than the cue together are scaled down in proportion, so the curve stays in order
  if (fi + fo > dur) {
    var scale = dur / (fi + fo);
    fi = fi * scale;
    fo = fo * scale;
  }
  // each curve below is a list of points in seconds from the cue start, and the cue's level is the lowest of them
  var curves = [];
  var fade = [{ t: 0, db: fi > 0 ? floor : gain }];
  if (fi > 0) fade.push({ t: fi, db: gain });
  if (fo > 0) fade.push({ t: dur - fo, db: gain });
  fade.push({ t: dur, db: fo > 0 ? floor : gain });
  curves.push(fade);
  // a dip from gain down to level between s and e (seconds from the cue start): down ending at s, up starting at e
  var dip = function (s, e, level) {
    if (e + rel <= 0 || s - atk >= dur) return;
    var raw = [{ t: s - atk, db: gain }, { t: s, db: level }, { t: e, db: level }, { t: e + rel, db: gain }];
    var c = [{ t: 0, db: dbAt(raw, 0) }];
    for (var j = 0; j < raw.length; j++) if (raw[j].t > 0 && raw[j].t < dur) c.push(raw[j]);
    c.push({ t: dur, db: dbAt(raw, dur) });
    curves.push(c);
  };
  // the words of the voice, the start of each moved lead seconds earlier so a first syllable is never under full music
  var merged = mergeSpeech(speech || [], duck.minPauseSec || 0);
  var talk = [];
  for (var i = 0; i < merged.length; i++) {
    talk.push({ s: merged[i].start - lead - cue.startSec, e: merged[i].end - cue.startSec });
    dip(talk[i].s, talk[i].e, under);
  }
  var beats = cue.dynamic && dyn ? cue.beats || [] : [];
  for (var bi = 0; bi < beats.length; bi++) {
    var bt = beats[bi];
    var bs = bt.start - cue.startSec;
    var be = bt.end - cue.startSec;
    if (bt.ownSound) dip(bs, be, floor);
    if (bt.peak && (!dyn.dropOn || dyn.dropOn.includes(bt.peak))) dip(bs - dyn.dropBeforeSec, bs + dyn.returnAfterSec, floor);
    if (bt.shows === 'explain') {
      var deep = Math.max(floor, under + dyn.explainExtraDb);
      for (var ti = 0; ti < talk.length; ti++) {
        var os = Math.max(talk[ti].s, bs);
        var oe = Math.min(talk[ti].e, be);
        if (oe > os) dip(os, oe, deep);
      }
    }
  }
  var times = [];
  for (var a = 0; a < curves.length; a++) for (var b = 0; b < curves[a].length; b++) times.push(curves[a][b].t);
  times.sort(function (x, y) { return x - y; });
  var low = function (t) {
    var m = Infinity;
    for (var q = 0; q < curves.length; q++) m = Math.min(m, dbAt(curves[q], t));
    return m;
  };
  // between two neighbouring times every curve is a straight line, so the lowest of them bends only where two cross
  var all = [];
  for (var k = 0; k < times.length; k++) {
    if (k > 0 && times[k] - times[k - 1] > 1e-9) {
      var t0 = times[k - 1];
      var t1 = times[k];
      for (var p = 0; p < curves.length; p++) {
        for (var r = p + 1; r < curves.length; r++) {
          var d0 = dbAt(curves[p], t0) - dbAt(curves[r], t0);
          var d1 = dbAt(curves[p], t1) - dbAt(curves[r], t1);
          if ((d0 < -1e-9 && d1 > 1e-9) || (d0 > 1e-9 && d1 < -1e-9)) all.push(t0 + ((t1 - t0) * d0) / (d0 - d1));
        }
      }
    }
    all.push(times[k]);
  }
  all.sort(function (x, y) { return x - y; });
  var pts = [];
  for (var n = 0; n < all.length; n++) {
    if (pts.length && all[n] - pts[pts.length - 1].t < 1e-9) continue;
    pts.push({ t: all[n], db: low(all[n]) });
  }
  // a point on a straight line between its neighbours says nothing
  var lean = [pts[0]];
  for (var m = 1; m < pts.length - 1; m++) {
    var prev = lean[lean.length - 1];
    var next = pts[m + 1];
    var onLine = prev.db + ((next.db - prev.db) * (pts[m].t - prev.t)) / (next.t - prev.t);
    if (Math.abs(onLine - pts[m].db) > 1e-9) lean.push(pts[m]);
  }
  if (pts.length > 1) lean.push(pts[pts.length - 1]);
  return lean.map(function (q) { return { t: Math.round((cue.startSec + q.t) * 1e6) / 1e6, db: Math.round(q.db * 1e6) / 1e6 }; });
}

/**
 * An ffmpeg expression for the linear gain at time t (seconds, as the volume filter's own clock), where t is measured
 * from t0 (the timeline second at which the filter's t is 0). A flat sum of gte()*lt() segments, each a straight line
 * in dB. Segments touch but never overlap; use it with volume=...:eval=frame.
 */
export function envelopeExpr(points, t0) {
  var parts = envelopeParts(points, t0, true);
  return parts.length ? parts.join('+') : '1';
}

var num = function (x) { return String(Math.round(x * 1e6) / 1e6); };

// ffmpeg 8.1 refuses a volume expression of more than about 90 segments ("Cannot allocate memory"; the gta6 cut's
// music had 119 on 2026-11-23), so a longer curve is cut into pieces of this many
export var MAX_SEGMENTS = 60;

/**
 * The volume filter (or filters, chained with commas) that applies the envelope: envelopeExpr's one filter when the
 * curve is short, else one filter per piece of MAX_SEGMENTS segments. A piece is its own segments inside its range
 * and 1 elsewhere in the curve, so the chain multiplies out to the envelope; outside the curve it is 0, as one
 * filter would be.
 */
export function envelopeVolume(points, t0) {
  var vol = function (e) { return "volume=eval=frame:volume='" + e + "'"; };
  if (points.length - 1 <= MAX_SEGMENTS) return vol(envelopeExpr(points, t0));
  var first = num(points[0].t - t0);
  var last = num(points[points.length - 1].t - t0);
  var out = [];
  for (var a = 0; a < points.length - 1; a += MAX_SEGMENTS) {
    var b = Math.min(a + MAX_SEGMENTS, points.length - 1);
    var closed = b === points.length - 1;
    var piece = points.slice(a, b + 1);
    var parts = envelopeParts(piece, t0, closed);
    var inPiece = 'gte(t,' + num(piece[0].t - t0) + ')*' + (closed ? 'lte' : 'lt') + '(t,' + num(piece[piece.length - 1].t - t0) + ')';
    parts.push('gte(t,' + first + ')*lte(t,' + last + ')*(1-' + inPiece + ')');
    out.push(vol(parts.join('+')));
  }
  return out.join(',');
}

// the gte()*lt() segments of envelopeExpr; closed: the last segment keeps its end (lte), else it stops short of it
function envelopeParts(points, t0, closed) {
  var parts = [];
  for (var i = 1; i < points.length; i++) {
    var a = points[i - 1];
    var b = points[i];
    var from = a.t - t0;
    var to = b.t - t0;
    if (!(to > from)) continue;
    // a segment holds from its start up to but not at its end, where the next one starts, so every t is in exactly one
    // segment; the last one keeps its end
    var upTo = i < points.length - 1 || !closed ? 'lt' : 'lte';
    var slope = (b.db - a.db) / (to - from);
    // t is clipped to the segment, so outside it the power stays finite (0 times infinity is not a number, and it would
    // silence everything it is summed with)
    var level = a.db === b.db ? num(a.db) : num(a.db) + '+' + num(slope) + '*(clip(t,' + num(from) + ',' + num(to) + ')-' + num(from) + ')';
    parts.push('gte(t,' + num(from) + ')*' + upTo + '(t,' + num(to) + ')*pow(10,(' + level + ')/20)');
  }
  return parts;
}
