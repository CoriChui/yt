import { getDb } from '../db.js';

/** The table of searches built from rising signals (src/yt/signal-searches.ts), with no other imports so the sweep and discovery can read it. */

export interface SignalSearch {
  query: string;
  /** `theme:<label>` or `signal:<id>`: what it was built from. */
  source: string;
  addedAt: string;
  expiresAt: string;
  discoveryAt: string | null;
}

function rowToSearch(r: { query: string; source: string; added_at: string; expires_at: string; discovery_at: string | null }): SignalSearch {
  return { query: r.query, source: r.source, addedAt: r.added_at, expiresAt: r.expires_at, discoveryAt: r.discovery_at };
}

/** The searches still alive, oldest first. */
export function activeSignalSearches(now: Date): SignalSearch[] {
  return (getDb().prepare(`SELECT * FROM signal_searches WHERE expires_at > ? ORDER BY added_at, query`).all(now.toISOString()) as Parameters<typeof rowToSearch>[0][]).map(rowToSearch);
}

/** Marks a signal search as run by discovery, so it is not run again at the next pass. */
export function markDiscoveryRan(query: string, now: Date): void {
  getDb().prepare(`UPDATE signal_searches SET discovery_at = ? WHERE query = ?`).run(now.toISOString(), query);
}

