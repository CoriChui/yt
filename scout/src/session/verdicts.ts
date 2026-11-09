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

type Row = { pitch_id: string; verdict: Verdict | 'undo'; reason: string | null; at: string };
type Live = { verdict: Verdict; reason: string; at: string };

/**
 * The verdicts that still count, per pitch, oldest first. Rows are never deleted: an 'undo' row voids
 * the newest verdict still counting for its pitch.
 */
function liveVerdicts(): Map<string, Live[]> {
  const rows = getDb().prepare('SELECT pitch_id, verdict, reason, at FROM verdicts ORDER BY at, rowid').all() as Row[];
  const out = new Map<string, Live[]>();
  for (const r of rows) {
    const stack = out.get(r.pitch_id) ?? [];
    if (r.verdict === 'undo') stack.pop();
    else stack.push({ verdict: r.verdict, reason: r.reason ?? '', at: r.at });
    out.set(r.pitch_id, stack);
  }
  return out;
}

/** The latest verdict of every pitch that has one, keyed by full pitch id. */
export function latestVerdicts(): Map<string, Live> {
  const out = new Map<string, Live>();
  for (const [id, stack] of liveVerdicts()) if (stack.length) out.set(id, stack[stack.length - 1]);
  return out;
}

/** What every verdict prints, so a wrong one typed on camera is one command away from undone. */
export const verdictUndoHint = (pitchId: string): string => `undo: yt scout verdict-undo ${pitchId.slice(0, 8)}`;

/** Voids the newest verdict of a pitch that still counts. Throws, writing nothing, when there is none. */
export function undoVerdict(idPrefix: string, now: Date): { pitch: Pitch; voided: Live } {
  const pitch = findPitchByPrefix(idPrefix);
  const voided = liveVerdicts().get(pitch.id)?.at(-1);
  if (!voided) throw new Error(`no verdict to undo for ${pitch.id.slice(0, 8)} (${pitch.title})`);
  getDb()
    .prepare('INSERT INTO verdicts (pitch_id, verdict, reason, at) VALUES (?, ?, ?, ?)')
    .run(pitch.id, 'undo', '', now.toISOString());
  return { pitch, voided };
}
