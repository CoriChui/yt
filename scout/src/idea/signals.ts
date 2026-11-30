import { getDb } from '../db.js';
import type { IdeaConfig } from './config.js';
import { matchEvents, type UpcomingEvent } from '../events/events.js';
import type { SignalMatch } from './types.js';

export const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'you', 'your', 'our', 'are', 'was', 'how', 'what', 'why', 'one', 'can', 'just', 'its', 'has', 'have']);
/** A signal or a viewer ask counts when it shares at least this many words with the idea. */
const MIN_SHARED = 2;
/** The match rule evidence is gathered with. 1 (or absent): 2 shared words. 2: plurals folded, generic words out. 3: one shared word is specific to the idea, and the scorer confirms each match and rival. */
export const MATCH_RULE = 3;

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

/** Everyday words that can be shared by two titles about anything. They count as shared, but never as the specific one. */
const WEAK = new Set([
  'own', 'where', 'when', 'who', 'which', 'made', 'making', 'get', 'got', 'their', 'them', 'they', 'there', 'then', 'than', 'his', 'her',
  'she', 'him', 'every', 'all', 'any', 'some', 'more', 'most', 'only', 'other', 'another', 'same', 'also', 'even', 'ever', 'never', 'not',
  'but', 'out', 'off', 'over', 'under', 'about', 'after', 'before', 'again', 'back', 'down', 'now', 'here', 'while', 'without', 'until',
  'did', 'doe', 'been', 'being', 'were', 'will', 'would', 'could', 'should', 'had', 'having', 'let', 'use', 'used', 'using', 'run', 'running',
  'real', 'really', 'thing', 'two', 'three', 'first', 'day', 'time', 'way', 'like', 'want', 'need', 'too', 'very', 'built', 'building',
]);

/** A word in this many of the idea's searches names the niche, not the idea. */
const NICHE_SEARCHES = 2;

/**
 * The idea's words that set it apart from its niche: not in the topic, not in two or more of its searches, not an
 * everyday word. "Game" and "own" are in half of all titles, so sharing them says nothing.
 */
export function specificTerms(terms: string[], topic: string, searches: string[], cfg: IdeaConfig): string[] {
  const niche = new Set(ideaTerms(topic, cfg));
  const bySearch = searches.map((q) => new Set(ideaTerms(q, cfg)));
  return terms.filter((t) => !WEAK.has(t) && !niche.has(t) && bySearch.filter((s) => s.has(t)).length < NICHE_SEARCHES);
}

/** Whether a title or comment may be about the idea: it shares at least 2 of the idea's words, one of them specific to it. The scorer confirms it. */
export const aboutIdea = (terms: string[], specific: string[], text: string): boolean => {
  const got = shared(terms, text);
  return got.length >= MIN_SHARED && got.some((t) => specific.includes(t));
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** The suggestion showing that people type this search: the search itself, or the search plus more words. */
export function suggestedAs(search: string, suggestions: string[]): string | null {
  const q = norm(search);
  return suggestions.find((s) => norm(s) === q || norm(s).startsWith(`${q} `)) ?? null;
}

/** Recent community signals and viewer asks that may be about the idea, from what the scout already collected. */
export function matchSignals(terms: string[], specific: string[], now: Date, cfg: IdeaConfig, upcoming: UpcomingEvent[] = []): SignalMatch {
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
    recent: signals.filter((s) => aboutIdea(terms, specific, s.title)),
    asks: asks.filter((a) => aboutIdea(terms, specific, a.text)),
    events: matchEvents(terms, upcoming, cfg).map(({ id, name, date, kind, source, daysUntil }) => ({ id, name, date, kind, source, daysUntil })),
    window: { total: signals.length, newest, asOf: now.toISOString() },
  };
}
