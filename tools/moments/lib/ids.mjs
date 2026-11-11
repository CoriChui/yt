// Moment ids come from what the moment is (time, side, kind, text), so a rerun gives the same ids and
// hook candidates and notes that point at one keep working.
import crypto from 'node:crypto';

const iso = (at) => (typeof at === 'number' ? new Date(at).toISOString() : String(at));

export function momentId(m) {
  return `m-${crypto.createHash('sha1').update(`${iso(m.at)}|${m.side}|${m.kind}|${m.text}`).digest('hex').slice(0, 8)}`;
}

/**
 * Every old moment stays (by id), except a marker moment whose marker has since been voided; fresh ones
 * are added, and one seen again takes its fresh `where`. Sorted by time.
 */
export function mergeMoments(old, fresh, { voidedMarkers = new Set() } = {}) {
  const byId = new Map(old.filter((m) => !(m.marker && voidedMarkers.has(m.marker))).map((m) => [m.id, m]));
  for (const m of fresh) byId.set(m.id, { ...(byId.get(m.id) ?? {}), ...m });
  return [...byId.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
