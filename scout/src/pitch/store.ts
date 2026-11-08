import { getDb } from '../db.js';
import type { Pitch } from './types.js';

interface Row {
  id: string; created_at: string; title: string; build: string | null; why_now: string | null;
  axes: string | null; evidence: string | null; effort_days: number | null; trend_life_days: number | null;
  strength: number | null; status: Pitch['status']; scores: string | null; rank: number | null;
  already_made: string | null; risk: string | null; rising_again: number;
  sent_daily_at: string | null; sent_alert_at: string | null; sent_weekly_at: string | null;
  short: string | null; promote: string | null; packaging: string | null; video_id: string | null;
}

const j = <T>(s: string | null, d: T): T => (s ? (JSON.parse(s) as T) : d);

export function rowToPitch(r: Row): Pitch {
  return {
    id: r.id,
    createdAt: r.created_at,
    title: r.title,
    build: r.build ?? '',
    whyNow: r.why_now ?? '',
    axes: j(r.axes, []),
    evidence: j(r.evidence, []),
    effortDays: r.effort_days ?? 0,
    trendLifeDays: r.trend_life_days ?? 0,
    strength: r.strength ?? 1,
    status: r.status,
    risingAgain: r.rising_again === 1,
    scores: j(r.scores, undefined),
    rank: r.rank ?? undefined,
    alreadyMade: j(r.already_made, undefined),
    risk: r.risk ?? undefined,
    sentDailyAt: r.sent_daily_at ?? undefined,
    sentAlertAt: r.sent_alert_at ?? undefined,
    sentWeeklyAt: r.sent_weekly_at ?? undefined,
    short: r.short ?? undefined,
    promote: j(r.promote, undefined),
    packaging: j(r.packaging, undefined),
    videoId: r.video_id ?? undefined,
  };
}

export function insertPitch(p: Pitch): void {
  getDb()
    .prepare(
      `INSERT INTO pitches (id, created_at, title, build, why_now, axes, evidence, effort_days, trend_life_days,
         strength, status, rising_again, scores, rank, risk, short, promote, packaging, video_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(p.id, p.createdAt, p.title, p.build, p.whyNow, JSON.stringify(p.axes), JSON.stringify(p.evidence),
      p.effortDays, p.trendLifeDays, p.strength, p.status, p.risingAgain ? 1 : 0,
      p.scores ? JSON.stringify(p.scores) : null, p.rank ?? null, p.risk ?? null, p.short ?? null,
      p.promote ? JSON.stringify(p.promote) : null, p.packaging ? JSON.stringify(p.packaging) : null, p.videoId ?? null);
}

export function updatePitch(id: string, fields: Partial<Pitch>): void {
  const map: Record<string, unknown> = {};
  if (fields.status !== undefined) map.status = fields.status;
  if (fields.scores !== undefined) map.scores = JSON.stringify(fields.scores);
  if (fields.rank !== undefined) map.rank = fields.rank;
  if (fields.alreadyMade !== undefined) map.already_made = JSON.stringify(fields.alreadyMade);
  if (fields.risk !== undefined) map.risk = fields.risk;
  if (fields.effortDays !== undefined) map.effort_days = fields.effortDays;
  if (fields.trendLifeDays !== undefined) map.trend_life_days = fields.trendLifeDays;
  if (fields.sentDailyAt !== undefined) map.sent_daily_at = fields.sentDailyAt;
  if (fields.sentAlertAt !== undefined) map.sent_alert_at = fields.sentAlertAt;
  if (fields.sentWeeklyAt !== undefined) map.sent_weekly_at = fields.sentWeeklyAt;
  if (fields.videoId !== undefined) map.video_id = fields.videoId;
  const keys = Object.keys(map);
  if (!keys.length) return;
  getDb()
    .prepare(`UPDATE pitches SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`)
    .run({ ...map, id });
}

export function queryPitches(where: string, params: unknown[] = []): Pitch[] {
  return (getDb().prepare(`SELECT * FROM pitches WHERE ${where}`).all(...params) as Row[]).map(rowToPitch);
}

/** The pitch whose id starts with `prefix` (8+ characters), so ids can be typed short. */
export function findPitchByPrefix(prefix: string): Pitch {
  const p = prefix.trim();
  if (p.length < 8) throw new Error('id prefix needs at least 8 characters');
  const rows = getDb().prepare(`SELECT * FROM pitches WHERE substr(id, 1, ?) = ? LIMIT 2`).all(p.length, p) as Row[];
  if (!rows.length) throw new Error(`no pitch with id ${p}`);
  if (rows.length > 1) throw new Error(`id ${p} matches several pitches`);
  return rowToPitch(rows[0]);
}
