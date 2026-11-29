import { existsSync, readFileSync } from 'node:fs';
import { loadSources, TRENDS_DEFAULTS, type Sources } from '../config.js';
import { getDb } from '../db.js';
import { risingSignals } from '../hooks/rising.js';
import { STOP } from '../idea/signals.js';
import { buildThemes, themeItems } from '../session/themes.js';
import { activeSignalSearches, type SignalSearch } from './signal-searches-store.js';

/**
 * Searches built from what is rising, so a trend no fixed search names still gets looked at. Each scout run adds up to
 * `max` new ones from the top themes and the top rising signals ("gta 6", "rust rewrite"). They live `days` days, at
 * most `live` at a time, and never edit sources.yaml. The sweep runs them with its own searches; discovery runs each once.
 */

const DAY = 86400_000;
const MAX_WORDS = 4;
/** Small words a title carries that no one types into a search. */
const FILLER = new Set(['via', 'a', 'an', 'of', 'to', 'in', 'on', 'at', 'by', 'is', 'it', 'be', 'as', 'or', 'now', 'new']);

const cleanWords = (title: string): string[] =>
  title
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^(show|ask|tell) hn:?/, ' ')
    .split(/[^\p{L}\p{N}.]+/u)
    .map((w) => w.replace(/^\.+|\.+$/g, ''))
    .filter((w) => w && !STOP.has(w) && !FILLER.has(w));

/** A search a viewer would type from a signal's title: lowercase words, no filler, at most 4. Empty when it would be one vague word. */
export function signalQuery(title: string): string {
  const words = cleanWords(title);
  return words.length >= 2 ? words.slice(0, MAX_WORDS).join(' ') : '';
}

/** One search holds the other as whole words, so the two would find the same videos. */
const overlaps = (a: string, b: string) => ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `);

/** The words of a search without filler, so "ai builds a game" and "ai builds game" compare equal. */
const norm = (q: string) => cleanWords(q).join(' ');

const WORDS_FILE = '/usr/share/dict/words';
let everydayWords: Set<string> | null = null;
/**
 * Whether a word is everyday English ("car", "secret", "world"): a lowercase entry of the system word list. A one-word
 * search for one finds anything at all, so a theme like that is no search. Names ("gta", "gilla") are not in the list.
 * Without the list nothing counts as everyday.
 */
export function everydayWord(w: string): boolean {
  if (!everydayWords) {
    everydayWords = new Set(existsSync(WORDS_FILE) ? readFileSync(WORDS_FILE, 'utf8').split('\n').filter((x) => x && x === x.toLowerCase()) : []);
  }
  return everydayWords.has(w);
}

/** Adds up to `max` new searches from the top themes, then the top rising signals. Returns the ones added. */
export function refreshSignalSearches(
  now: Date,
  sources: Sources = loadSources(),
  generic: string[] = [],
  everyday: (w: string) => boolean = everydayWord,
): SignalSearch[] {
  const cfg = sources.trends?.signalSearches ?? TRENDS_DEFAULTS.signalSearches;
  const db = getDb();
  db.prepare(`DELETE FROM signal_searches WHERE expires_at <= ?`).run(new Date(now.getTime() - 30 * DAY).toISOString());
  const live = activeSignalSearches(now);
  const room = Math.min(cfg.max, Math.max(0, cfg.live - live.length));
  if (!room) return [];

  const have = [...live.map((s) => s.query), ...sources.sweepQueries, ...sources.discoveryQueries].map(norm);
  const candidates: Array<{ query: string; source: string }> = [];
  for (const t of buildThemes(themeItems(now), { generic, limit: 10 })) {
    // a named alias ("gta 6") searches better than its bare word ("gta")
    const query = [t.label, ...t.aliases].find((x) => x.includes(' ')) ?? t.label;
    if (!query.includes(' ') && everyday(query)) continue;
    candidates.push({ query, source: `theme:${t.label}` });
  }
  for (const s of risingSignals(now, 20)) candidates.push({ query: signalQuery(s.title), source: `signal:${s.id}` });

  const insert = db.prepare(`INSERT OR REPLACE INTO signal_searches (query, source, added_at, expires_at, discovery_at) VALUES (?, ?, ?, ?, NULL)`);
  const added: SignalSearch[] = [];
  for (const c of candidates) {
    if (added.length >= room) break;
    const key = norm(c.query);
    if (!key || have.some((h) => overlaps(h, key))) continue;
    have.push(key);
    const expiresAt = new Date(now.getTime() + cfg.days * DAY).toISOString();
    insert.run(key, c.source, now.toISOString(), expiresAt);
    added.push({ query: key, source: c.source, addedAt: now.toISOString(), expiresAt, discoveryAt: null });
  }
  return added;
}
