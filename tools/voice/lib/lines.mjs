// The lines to record and the takes that read them (yt voice booth and yt voice assemble).
//
// A line: { n, label, slug, text, slotStart, slotEnd } (timeline seconds where it should be read). A segment: one stretch of
// recording, { file, offset, dur, voiced } (offset: where the take started on the timeline; voiced: where it has voice, from
// voicedSpans). Ported from the nes-rebuild booth, where these rules ran over five days of real takes.
/** The words of a line, as the page highlights them. */
export const words = (s) => s.split(/\s+/).filter(Boolean);

/** A short file-safe name for a beat label: "TOOLS 5: what REA sent back" -> "tools-5". */
export function slug(label) {
  const head = String(label).split(':')[0];
  return head.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'line';
}

/**
 * The stretch of timeline that belongs to line i: from a little before its slot (never before the previous slot ends) to the next
 * slot's start (at most 8 s after its own slot). A take's audio in this stretch is that line's reading.
 */
export function lineRegion(lines, i) {
  const l = lines[i];
  const prevEnd = i > 0 ? lines[i - 1].slotEnd : 0;
  const nextStart = i + 1 < lines.length ? lines[i + 1].slotStart : Infinity;
  const a = Math.max(prevEnd, l.slotStart - 0.5, 0);
  const b = Math.min(nextStart - 0.05, l.slotEnd + 8);   // up to the next line: a reading that runs long is never cut off
  return [+a.toFixed(3), +Math.max(b, l.slotEnd).toFixed(3)];
}

/**
 * Where a take has voice, as timeline stretches: 20 ms windows louder than `floorDb` (RMS), joined across gaps under `gap`
 * seconds. samples: Float32Array (mono), rate: Hz, offset: where the take starts on the timeline. Returns [[start, end], ...].
 */
export function voicedSpans(samples, rate, offset = 0, floorDb = -45, gap = 0.25) {
  const win = Math.max(1, Math.round(rate * 0.02)), floor = 10 ** (floorDb / 20);
  const out = [];
  for (let i = 0; i + win <= samples.length; i += win) {
    let sum = 0;
    for (let j = i; j < i + win; j++) sum += samples[j] * samples[j];
    if (Math.sqrt(sum / win) <= floor) continue;
    const a = offset + i / rate, b = offset + (i + win) / rate, last = out[out.length - 1];
    if (last && a - last[1] < gap) last[1] = b;
    else out.push([a, b]);
  }
  return out.map(([a, b]) => [+a.toFixed(3), +b.toFixed(3)]);
}

/**
 * Which recorded segment holds each line. segments: [{ file, offset, dur, voiced? }] in the order they were recorded (seconds on
 * the timeline; voiced: where the take has voice, from voicedSpans). A segment is a take of a line when it has at least 0.5 s of
 * voice in the line's slot (or 30% of a shorter slot), so a breath or a click nearby doesn't count (an older segment without
 * `voiced` must instead have recorded the line's whole stretch). The line uses, in order: its
 * approved take; the take you picked for it (picked: { [slug]: file }); the newest take. A reset line ignores every segment
 * recorded before its reset (cleared: { [slug]: number of segments at the reset }). approved, picked and cleared are keyed by the
 * line's slug, which stays put when lines before it are added or removed; the result is keyed by the line's number.
 * Returns { [n]: { file, region: [a, b], approved, takes: [every take's file, oldest first] } } for every line that has a take.
 */
/** Seconds of voice inside [a, b]. */
const voicedIn = (spans, a, b) => spans.reduce((sum, [x, y]) => sum + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0);

export function assignTakes(lines, segments, approved = {}, cleared = {}, picked = {}) {
  const out = {};
  lines.forEach((l, i) => {
    const region = lineRegion(lines, i);
    const takes = segments
      .filter((s, k) => k >= (cleared[l.slug] ?? 0))
      .filter((s) => (s.voiced
        ? voicedIn(s.voiced, l.slotStart - 0.3, l.slotEnd + 0.3) >= Math.min(0.5, 0.3 * (l.slotEnd - l.slotStart))
        : s.offset <= region[0] + 0.25 && s.offset + s.dur >= l.slotEnd - 0.05))
      .map((s) => s.file);
    const pin = approved[l.slug];
    if (pin && segments.some((s) => s.file === pin)) {
      out[l.n] = { file: pin, region, approved: true, takes: takes.includes(pin) ? takes : [...takes, pin] };
      return;
    }
    if (!takes.length) return;
    const file = takes.includes(picked[l.slug]) ? picked[l.slug] : takes[takes.length - 1];
    out[l.n] = { file, region, approved: false, takes };
  });
  return out;
}

/**
 * Where the voice is in a take: the first and last 20 ms window louder than `floorDb` (dBFS, RMS).
 * samples: Float32Array (mono), rate: Hz. Returns { start, end, peakDb } in seconds from the take's start, or null when silent.
 */
export function speechSpan(samples, rate, floorDb = -40) {
  const win = Math.max(1, Math.round(rate * 0.02));
  const floor = 10 ** (floorDb / 20);
  let first = -1;
  let last = -1;
  let peak = 0;
  for (let i = 0; i + win <= samples.length; i += win) {
    let sum = 0;
    for (let j = i; j < i + win; j++) {
      const v = samples[j];
      sum += v * v;
      if (Math.abs(v) > peak) peak = Math.abs(v);
    }
    if (Math.sqrt(sum / win) > floor) {
      if (first < 0) first = i;
      last = i + win;
    }
  }
  if (first < 0) return null;
  return { start: first / rate, end: last / rate, peakDb: 20 * Math.log10(peak || 1e-9) };
}

/**
 * The stretch of a take that belongs to a line: the voiced stretches the line's region holds most of (so a word read a little
 * past the slot stays whole with its line, and a line does not start with the end of the one before it), plus a little air,
 * never into a neighbouring stretch. voiced: the segment's stretches; region: [a, b]. Returns { from, to, v0, v1 } in
 * timeline seconds, or null when the take has no voice in the region. With no stretch mostly inside, the voice inside the
 * region is used, cut at its edges.
 */
export function lineStretch(voiced, [a, b], { before = 0.12, after = 0.25 } = {}) {
  const own = voiced.filter(([p, q]) => Math.min(q, b) - Math.max(p, a) > (q - p) / 2);
  if (own.length) {
    const v0 = own[0][0], v1 = own[own.length - 1][1];
    const prev = voiced.filter(([, q]) => q <= v0).map(([, q]) => q).pop();
    const next = voiced.find(([p]) => p >= v1)?.[0];
    const from = Math.max(v0 >= a ? a : -Infinity, prev !== undefined ? prev + 0.05 : -Infinity, v0 - before);
    const to = Math.min(v1 <= b ? b : Infinity, next !== undefined ? next - 0.05 : Infinity, v1 + after);
    return { from: +from.toFixed(3), to: +to.toFixed(3), v0, v1 };
  }
  const cut = voiced.filter(([p, q]) => q > a && p < b).map(([p, q]) => [Math.max(p, a), Math.min(q, b)]);
  if (!cut.length) return null;
  const v0 = cut[0][0], v1 = cut[cut.length - 1][1];
  return { from: +Math.max(a, v0 - before).toFixed(3), to: +Math.min(b, v1 + after).toFixed(3), v0, v1 };
}
