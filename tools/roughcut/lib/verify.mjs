// Checks a cut list against its footage: each clip may name text that must be on screen while it
// plays ("verify"). `roughcut verify` reads the frames around the clip with on-device OCR and this
// file decides, per clip, whether the text shows up inside the clip, somewhere else, or not at all.

/** Lowercase, one space, plain quotes and dashes, no bullet dots: OCR and wrapping noise goes away. */
export function norm(s) {
  return String(s)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[•·]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Seconds of footage to read for a clip: searchSec (or the default) before and after it. */
export function searchWindow(beat, defaultSec) {
  const pad = beat.searchSec ?? defaultSec;
  return { from: Math.max(0, beat.inSec - pad), to: beat.inSec + beat.durSec + pad };
}

/** First and last sample time where text appears; lines of one frame are joined, so wraps match. */
export function sightings(samples, text) {
  const want = norm(text);
  let first = null;
  let last = null;
  for (const s of samples) {
    if (norm(s.lines.join(' ')).includes(want)) {
      if (first === null) first = s.t;
      last = s.t;
    }
  }
  return first === null ? null : { first, last };
}

/**
 * One clip's verdict from samples [{t, lines}] (t in source seconds):
 *  ok        every text is on screen at some point inside the clip
 *  moved     every text is found, but at least one never inside the clip; suggestIn starts 1 s before it
 *  missing   a text is not in the searched footage
 *  unchecked the clip names no text
 */
export function judge(beat, samples) {
  if (!beat.verify?.length) return { status: 'unchecked', found: [] };
  const end = beat.inSec + beat.durSec;
  const found = beat.verify.map((text) => ({ text, ...(sightings(samples, text) ?? { first: null, last: null }) }));
  if (found.some((f) => f.first === null)) return { status: 'missing', found };
  // inside the clip: some sighting between in and end, or seen before and still there after in
  const inside = (f) => f.last >= beat.inSec && f.first <= end;
  if (found.every(inside)) return { status: 'ok', found };
  const firstSeen = Math.min(...found.filter((f) => !inside(f)).map((f) => f.first));
  return { status: 'moved', found, suggestIn: Math.max(0, firstSeen - 1) };
}
