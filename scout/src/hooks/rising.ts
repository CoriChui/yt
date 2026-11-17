import { getDb } from '../db.js';
import { median } from '../yt/outliers.js';
import type { Signal, SignalSource } from './types.js';

const WINDOW_H = 48;
const MULTIPLE = 3;
const RECENCY_ONLY = new Set(['release', 'itch', 'wikipedia']);
const CHART = new Set(['steam', 'reddit', 'hf']);
/** Reddit RSS has no votes: score is 26 - position in hot, so 21+ means the top 5. */
const REDDIT_TOP = 21;

/**
 * Rising = first seen in the last 48h and either a recency source (release, itch; a Wikipedia page only becomes a
 * signal once its views jumped, so it needs no second test), a new entry on a
 * chart (Steam top sellers, Hugging Face trending, top 5 of a subreddit's hot list) once that chart has history, or a score
 * at least 3x the source group's median (HN, GitHub).
 */
export function isRising(
  s: { score: number; firstSeen: string; source: string },
  sourceMedian: number | null,
  now: Date,
  sourceHasHistory = true,
): boolean {
  if (now.getTime() - new Date(s.firstSeen).getTime() > WINDOW_H * 3600_000) return false;
  if (RECENCY_ONLY.has(s.source)) return true;
  if (s.source === 'reddit' && s.score < REDDIT_TOP) return false;
  if (CHART.has(s.source)) return sourceHasHistory;
  return sourceMedian !== null && sourceMedian > 0 && s.score >= MULTIPLE * sourceMedian;
}

/** Each subreddit is its own chart. */
export function groupOf(id: string, source: string): string {
  if (source === 'reddit') return id.split(':').slice(0, 2).join(':');
  return source;
}

export type RisingSignal = Signal & { firstSeen: string; multiple: number | null };

export function risingSignals(now: Date, limit = 30): RisingSignal[] {
  const since = new Date(now.getTime() - 7 * 86400_000).toISOString();
  const rows = getDb()
    .prepare(`SELECT id, source, url, title, score, tier, first_seen FROM signals WHERE last_seen >= ?`)
    .all(since) as Array<{ id: string; source: SignalSource; url: string; title: string; score: number; tier: string | null; first_seen: string }>;

  const scores = new Map<string, number[]>();
  const history = new Map<string, boolean>();
  const cutoff = now.getTime() - WINDOW_H * 3600_000;
  for (const r of rows) {
    const g = groupOf(r.id, r.source);
    (scores.get(g) ?? scores.set(g, []).get(g)!).push(r.score);
    if (new Date(r.first_seen).getTime() < cutoff) history.set(g, true);
  }

  const out: RisingSignal[] = [];
  for (const r of rows) {
    const g = groupOf(r.id, r.source);
    const med = RECENCY_ONLY.has(r.source) || CHART.has(r.source) ? null : median(scores.get(g) ?? []);
    if (!isRising({ score: r.score, firstSeen: r.first_seen, source: r.source }, med, now, history.get(g) ?? false)) continue;
    out.push({
      id: r.id,
      source: r.source,
      url: r.url,
      title: r.title,
      score: r.score,
      tier: (r.tier as 'top' | 'normal' | null) ?? undefined,
      firstSeen: r.first_seen,
      multiple: med ? r.score / med : null,
    });
  }
  const topFirst = (s: RisingSignal) => (s.tier === 'top' ? 0 : 1);
  return out
    .sort((a, b) => topFirst(a) - topFirst(b) || (b.multiple ?? 0) - (a.multiple ?? 0))
    .slice(0, limit);
}
