import { getDb } from '../db.js';
import { isoWeek, localDate, localHourMinute } from '../time.js';

export type SlotKind = 'daily' | 'weekly';

/**
 * The slot that should be sent now, or null. Daily: from 08:00 local until midnight, once per day.
 * Weekly: Sunday from 10:00 local until midnight; a missed Sunday is skipped.
 */
export function dueSlot(kind: SlotKind, now: Date, tz: string, sent: (slot: string) => boolean): string | null {
  const { h, weekday } = localHourMinute(now, tz);
  if (kind === 'daily') {
    if (h < 8) return null;
    const slot = localDate(now, tz);
    return sent(slot) ? null : slot;
  }
  if (weekday !== 0 || h < 10) return null;
  const slot = isoWeek(now, tz);
  return sent(slot) ? null : slot;
}

export function isSent(kind: SlotKind, slot: string): boolean {
  return !!getDb().prepare('SELECT 1 FROM sends WHERE kind = ? AND slot = ?').get(kind, slot);
}

/** Records a send; false if that slot was already recorded (guards double sends). */
export function markSent(kind: SlotKind, slot: string, now: Date): boolean {
  const r = getDb()
    .prepare('INSERT OR IGNORE INTO sends (kind, slot, sent_at) VALUES (?, ?, ?)')
    .run(kind, slot, now.toISOString());
  return r.changes === 1;
}
