import { getDb } from '../db.js';
import type { IdeaConfig } from './config.js';
import type { SignalMatch } from './types.js';

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'you', 'your', 'our', 'are', 'was', 'how', 'what', 'why', 'one', 'can', 'just', 'its', 'has', 'have']);
/** A signal or a viewer ask counts when it shares at least this many words with the idea. */
const MIN_SHARED = 2;

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The idea's words that matter: 3 letters or more, no filler words, each once. */
export function ideaTerms(text: string): string[] {
  return [...new Set(words(text).filter((w) => w.length >= 3 && !STOP.has(w)))];
}

const shared = (terms: string[], text: string) => {
  const have = new Set(words(text));
  return terms.filter((t) => have.has(t)).length;
};

/** Whether a title or comment is about the idea: it shares at least 2 of the idea's words. */
export const aboutIdea = (terms: string[], text: string): boolean => shared(terms, text) >= MIN_SHARED;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** The suggestion showing that people type this search: the search itself, or the search plus more words. */
export function suggestedAs(search: string, suggestions: string[]): string | null {
  const q = norm(search);
  return suggestions.find((s) => norm(s) === q || norm(s).startsWith(`${q} `)) ?? null;
}

/** Recent community signals and viewer asks about the idea, from what the scout already collected. */
export function matchSignals(terms: string[], now: Date, cfg: IdeaConfig): SignalMatch {
  const since = new Date(now.getTime() - cfg.trendDays.value * 86400_000).toISOString();
  const signals = getDb()
    .prepare('SELECT id, source, title, score, url FROM signals WHERE last_seen >= ? ORDER BY score DESC')
    .all(since) as SignalMatch['recent'];
  // how much the scout had collected: zero signals in the window is missing data, not "nobody talks about it"
  const newest = (getDb().prepare('SELECT MAX(last_seen) AS t FROM signals').get() as { t: string | null }).t;
  const asks = getDb()
    .prepare('SELECT id, text, likes FROM comment_requests ORDER BY likes DESC')
    .all() as SignalMatch['asks'];
  return {
    recent: signals.filter((s) => aboutIdea(terms, s.title)),
    asks: asks.filter((a) => aboutIdea(terms, a.text)),
    window: { total: signals.length, newest, asOf: now.toISOString() },
  };
}
