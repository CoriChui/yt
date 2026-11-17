import { getDb } from '../db.js';

export type SignalSource = 'hn' | 'reddit' | 'github' | 'release' | 'steam' | 'itch' | 'hf' | 'wikipedia';

export interface Signal {
  id: string;
  source: SignalSource;
  url: string;
  title: string;
  score: number;
  tier?: 'top' | 'normal';
}

/** Insert or refresh a signal; first_seen never moves. */
export function upsertSignal(s: Signal, now: Date): void {
  getDb()
    .prepare(
      `INSERT INTO signals (id, source, url, title, score, tier, first_seen, last_seen)
       VALUES (@id, @source, @url, @title, @score, @tier, @now, @now)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, url = excluded.url,
         score = excluded.score, tier = excluded.tier, last_seen = excluded.last_seen`,
    )
    .run({ ...s, tier: s.tier ?? null, now: now.toISOString() });
}

export const UA = 'video-idea-scout/0.1 (personal trend digest)';

export async function fetchJson<T>(url: string, headers: Record<string, string> = {}): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

export function saveAll(signals: Signal[], now: Date): Signal[] {
  for (const s of signals) upsertSignal(s, now);
  return signals;
}
