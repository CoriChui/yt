import { getDb } from '../db.js';
import { findPitchByPrefix } from '../pitch/store.js';
import type { Pitch } from '../pitch/types.js';

export type Verdict = 'taken' | 'skipped' | 'liked';
const VERDICTS: Verdict[] = ['taken', 'skipped', 'liked'];

/** Records the owner's reaction to a pitch (id or 8+ character prefix). A pitch may get several; the latest counts. */
export function addVerdict(idPrefix: string, verdict: string, reason: string, now: Date): Pitch {
  if (!(VERDICTS as string[]).includes(verdict)) throw new Error('verdict must be taken, skipped or liked');
  const pitch = findPitchByPrefix(idPrefix);
  getDb()
    .prepare('INSERT INTO verdicts (pitch_id, verdict, reason, at) VALUES (?, ?, ?, ?)')
    .run(pitch.id, verdict, reason.trim(), now.toISOString());
  return pitch;
}

/** The latest verdict of every pitch that has one, keyed by full pitch id. */
export function latestVerdicts(): Map<string, { verdict: Verdict; reason: string; at: string }> {
  const rows = getDb()
    .prepare('SELECT pitch_id, verdict, reason, at FROM verdicts ORDER BY at, rowid')
    .all() as Array<{ pitch_id: string; verdict: Verdict; reason: string | null; at: string }>;
  const out = new Map<string, { verdict: Verdict; reason: string; at: string }>();
  for (const r of rows) out.set(r.pitch_id, { verdict: r.verdict, reason: r.reason ?? '', at: r.at });
  return out;
}
