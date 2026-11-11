// Asciicast v3 helpers: read, cut a time window, clean up for rendering.
// v3 lines after the header are [interval, code, data], interval = seconds since the previous event.

export function parseCast(text) {
  const lines = text.split('\n').filter(Boolean);
  const header = JSON.parse(lines[0]);
  if (header.version !== 3) throw new Error(`asciicast version ${header.version}, expected 3`);
  return { header, events: lines.slice(1).map((l) => JSON.parse(l)) };
}

export function serializeCast({ header, events }) {
  return [JSON.stringify(header), ...events.map((e) => JSON.stringify(e))].join('\n') + '\n';
}

/** Seconds since the cast started for "HH:MM[:SS]" (local time on the cast's day) or a plain number. */
export function toOffset(header, value) {
  if (value === undefined || value === null) return null;
  if (!String(value).includes(':')) return Number(value);
  const [h, m, s = 0] = String(value).split(':').map(Number);
  const start = new Date(header.timestamp * 1000);
  const at = new Date(start);
  at.setHours(h, m, s, 0);
  return (at.getTime() - start.getTime()) / 1000;
}

/**
 * Keeps the screen as it was at `from` (everything before is replayed at once) and the events up to
 * `to`. The new header's timestamp is the wall time of `from`.
 */
export function cutCast({ header, events }, from = 0, to = Infinity) {
  let t = 0;
  let last = 0;
  const out = [];
  for (const [interval, code, data] of events) {
    t += interval;
    if (t > to) break;
    if (t < from) {
      out.push([0, code, data]);
    } else {
      out.push([Number((t - Math.max(from, last)).toFixed(6)), code, data]);
      last = t;
    }
  }
  return { header: { ...header, timestamp: header.timestamp + Math.max(0, from) }, events: out };
}

/** Terminal output only, with no-break spaces as plain spaces (fallback fonts draw them as glyphs). */
export function cleanForRender(cast) {
  return {
    header: cast.header,
    events: cast.events.map(([i, code, data]) => [i, code, code === 'o' ? data.replaceAll(' ', ' ') : data]),
  };
}

export function lengthOf({ events }) {
  return events.reduce((t, [i]) => t + i, 0);
}
