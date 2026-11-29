import { getDb } from '../db.js';
import type { IdeaConfig } from './config.js';
import { matchEvents, type UpcomingEvent } from '../events/events.js';
import type { SignalMatch } from './types.js';

export const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'you', 'your', 'our', 'are', 'was', 'how', 'what', 'why', 'one', 'can', 'just', 'its', 'has', 'have']);
/** A signal or a viewer ask counts when it shares at least this many words with the idea. */
const MIN_SHARED = 2;
/** The match rule evidence is gathered with; evidence without it was matched the old way (2 shared words, no stemming, no generic words). */
export const MATCH_RULE = 2;

/** Folds a simple plural: boxes stay boxes, "worlds" becomes "world", "ies" becomes "y"; short words and "ss", "us", "is" endings stay. */
export function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

/** The words of a text, lowercased, split on anything that is not a letter or digit, plurals folded. */
export const foldedWords = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stem);

/** The idea's words that matter: 3 letters or more, no filler or generic words, plurals folded, each once. */
export function ideaTerms(text: string, cfg: IdeaConfig): string[] {
  const generic = new Set(cfg.genericWords.words.map((w) => stem(w.toLowerCase())));
  return [...new Set(foldedWords(text).filter((w) => w.length >= 3 && !STOP.has(w) && !generic.has(w)))];
}

const shared = (terms: string[], text: string) => {
  const have = new Set(foldedWords(text));
  return terms.filter((t) => have.has(t));
};

/** Whether a title or comment is about the idea: it shares at least 2 of the idea's words. */
export const aboutIdea = (terms: string[], text: string): boolean => shared(terms, text).length >= MIN_SHARED;

/**
 * Whether a video found by searching the topic is about the idea. The search already returns videos that carry the
 * topic's words, so those alone prove nothing: the title must share at least 2 of the idea's words and at least
 * one of them must come from outside the topic.
 */
export const aboutMade = (terms: string[], topicTerms: string[], text: string): boolean => {
  const got = shared(terms, text);
  return got.length >= MIN_SHARED && got.some((t) => !topicTerms.includes(t));
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** The suggestion showing that people type this search: the search itself, or the search plus more words. */
export function suggestedAs(search: string, suggestions: string[]): string | null {
  const q = norm(search);
  return suggestions.find((s) => norm(s) === q || norm(s).startsWith(`${q} `)) ?? null;
}

/** Recent community signals and viewer asks about the idea, from what the scout already collected. */
export function matchSignals(terms: string[], now: Date, cfg: IdeaConfig, upcoming: UpcomingEvent[] = []): SignalMatch {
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
    events: matchEvents(terms, upcoming, cfg).map(({ id, name, date, kind, source, daysUntil }) => ({ id, name, date, kind, source, daysUntil })),
    window: { total: signals.length, newest, asOf: now.toISOString() },
  };
}
