import { loadSources } from '../config.js';
import { getDb } from '../db.js';
import { fetchJson } from './types.js';

const NEW_DAYS = 7;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The suggestion list from a `[query, [suggestion, ...], ...]` reply; [] for anything else. */
export function parseSuggest(body: unknown): string[] {
  if (!Array.isArray(body) || !Array.isArray(body[1])) return [];
  const list = body[1] as unknown[];
  return list.every((s) => typeof s === 'string') ? (list as string[]) : [];
}

/** YouTube search suggestions for one query (unofficial endpoint, no quota); [] on any failure. */
export async function fetchSuggestions(query: string): Promise<string[]> {
  const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(query)}`;
  return parseSuggest(await fetchJson<unknown>(url));
}

const UPSERT = `INSERT INTO suggestions (query, suggestion, first_seen, last_seen) VALUES (?, ?, ?, ?)
  ON CONFLICT(query, suggestion) DO UPDATE SET last_seen = excluded.last_seen`;

/** Fetches and stores the suggestions for one query; first_seen never moves. */
async function fetchAndStore(query: string, at: string): Promise<string[]> {
  const list = await fetchSuggestions(query);
  const upsert = getDb().prepare(UPSERT);
  for (const s of list) upsert.run(query, s, at, at);
  return list;
}

/** Stores the suggestions for each query; first_seen never moves. Returns the rows touched. */
export async function collectSuggestions(
  now: Date,
  queries: string[] = loadSources().discoveryQueries,
  delayMs = 1000,
): Promise<number> {
  const at = now.toISOString();
  let n = 0;
  for (const [i, q] of queries.entries()) {
    if (i > 0 && delayMs) await sleep(delayMs);
    n += (await fetchAndStore(q, at)).length;
  }
  // One failed query is skipped; nothing at all means the endpoint is down, which the pack header should show.
  if (queries.length && n === 0) throw new Error('no suggestions for any query (endpoint down or rate limited)');
  return n;
}

/**
 * A one-off topic check (`just suggest`): the suggestions, stored under the topic so they resolve as `q:` refs.
 * The first check of a topic marks nothing new in the pack; a later check of the same topic does.
 */
export async function suggestFor(topic: string, now: Date): Promise<string[]> {
  return fetchAndStore(topic, now.toISOString());
}

/**
 * Suggestions first seen in the last 7 days for a query that already had older ones
 * (the first fetch of a query marks nothing as new). Newest first.
 */
export function newSuggestions(now: Date, limit = 30): Array<{ query: string; suggestion: string; firstSeen: string }> {
  const since = new Date(now.getTime() - NEW_DAYS * 86400_000).toISOString();
  return getDb()
    .prepare(
      `SELECT s.query, s.suggestion, s.first_seen AS firstSeen FROM suggestions s
       WHERE s.first_seen >= ? AND s.first_seen <= ?
         AND EXISTS (SELECT 1 FROM suggestions o WHERE o.query = s.query AND o.first_seen < s.first_seen)
       ORDER BY s.first_seen DESC, s.query, s.suggestion LIMIT ?`,
    )
    .all(since, now.toISOString(), limit) as Array<{ query: string; suggestion: string; firstSeen: string }>;
}
