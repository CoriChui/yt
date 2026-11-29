import { getDb } from '../db.js';
import { loadSources, TRENDS_DEFAULTS, type Sources } from '../config.js';
import { loadIdeaConfig } from '../idea/config.js';
import { foldedWords, STOP, stem } from '../idea/signals.js';
import { viewsPerDay } from '../yt/outliers.js';
import { networkFlags } from '../yt/network.js';
import { sweepBreakouts } from './sweep.js';

/**
 * Themes: what several separate channels hit in the last 14 days, found by the words their titles share. The pack reads
 * these first, so the lead sees about 10 lines before 150. Words use the idea score's rule (plural folding, the generic
 * word list), plus named things kept whole: a game or model with a number ("GTA 6", "Gemini 3").
 */

const DAY = 86400_000;
export const THEME_DAYS = 14;
/** A term whose videos sit this much inside an earlier, bigger theme is the same theme under another name. */
const SAME_THEME = 0.8;
const MAX_ALIASES = 2;

/** Words that sit before a number in a title without naming anything ("in 7 days", "part 2", "top 10"). */
const NOT_A_NAME = new Set(['day', 'days', 'hour', 'hours', 'week', 'weeks', 'month', 'months', 'year', 'years', 'part', 'episode', 'ep', 'level', 'round', 'top', 'number', 'no', 'in', 'for', 'of', 'to', 'at', 'on', 'by', 'with', 'last', 'every', 'only', 'under', 'over', 'minute', 'minutes', 'second', 'seconds', 'rule', 'rules', 'step', 'steps', 'way', 'ways', 'thing', 'things', 'time', 'times', 'first', 'next', 'after', 'before', 'about', 'from', 'than', 'and', 'but', 'the', 'a']);

export interface ThemeItem {
  /** The ref a pitch cites: `o:<id>` for a sweep breakout, `v:<id>` for a chart outlier or a network flag. */
  ref: string;
  /** One key per channel, so two videos of one channel count once. */
  channelKey: string;
  channel: string;
  title: string;
  views: number;
  perDay: number;
  publishedAt: string;
  from: 'sweep' | 'charts' | 'network';
}

export interface Theme {
  label: string;
  aliases: string[];
  channels: number;
  /** Views per day of every video in the theme added up. */
  perDaySum: number;
  /** The video with the most views per day. */
  best: ThemeItem;
  items: ThemeItem[];
}

/**
 * Title words that say how a video is framed, not what it is about ("[FULL]", "every", "only", "top", "best").
 * Without them the top themes were the format words themselves (2026-11-29 pack: "day", "built", "actually", "full").
 */
const TITLE_FILLER = new Set([
  'full', 'time', 'top', 'only', 'every', 'best', 'new', 'own', 'worth', 'ever', 'really', 'actually', 'part', 'official',
  'video', 'episode', 'live', 'real', 'first', 'last', 'day', 'week', 'month', 'year', 'hour', 'minute', 'made', 'built',
  'make', 'build', 'tried', 'tested', 'test', 'let', 'survived', 'survive', 'happen', 'happens', 'happened', 'after',
  'went', 'got', 'get', 'ate', 'insane', 'crazy', 'shorts', 'short', 'trailer', 'teaser', 'clip', 'clips', 'highlight',
  'highlights', 'reaction', 'react', 'lyric', 'lyrics', 'visualizer', 'audio', 'version', 'remix', 'feat',
]);

/** Plain English function words (pronouns, helpers, small adverbs). The idea score's STOP list is short on purpose. */
const FUNCTION_WORDS = new Set([
  'his', 'her', 'hers', 'she', 'him', 'they', 'them', 'their', 'theirs', 'there', 'here', 'now', 'all', 'were', 'been',
  'being', 'had', 'its', 'mine', 'yours', 'who', 'whom', 'which', 'these', 'those', 'than', 'then', 'onto', 'without',
  'about', 'over', 'under', 'out', 'off', 'again', 'very', 'could', 'would', 'should', 'will', 'shall', 'may', 'might',
  'must', 'did', 'does', 'doe', 'done', 'not', 'don', 'won', 'can', 'cant', 'isn', 'wasn', 'when', 'where', 'while',
  'because', 'some', 'any', 'more', 'most', 'much', 'many', 'too', 'also', 'even', 'still', 'yet', 'ever', 'never',
  'into', 'through', 'like', 'way', 'thing', 'everything', 'everyone', 'someone', 'nobody', 'nothing', 'something',
  'myself', 'yourself', 'himself', 'herself', 'themselves', 'two', 'three', 'four', 'five', 'ten', 'hundred', 'thousand',
  'million', 'billion', 'but', 'yes', 'why', 'say', 'said', 'see', 'saw', 'look', 'know', 'want', 'need', 'gets',
]);

/** Words the plural rule would cut wrong ("christmas" to "christma"). */
const NO_FOLD = new Set(['christmas', 'gas', 'texas', 'vegas', 'atlas', 'canvas', 'pancreas', 'xmas', 'bonus', 'news', 'chaos', 'cosmos']);

const ALL_CAPS = /^[A-Z][A-Z0-9]{1,5}$/;
const SMALL_NUMBER = /^\d{1,2}(\.\d{1,2})?$/;
const NAMED_CAP = /^\p{Lu}[\p{L}\p{N}]{2,}$/u;

/**
 * The terms of one title: its words (3 letters or more, no filler, no generic words, plurals folded) and the named
 * things kept whole. A named thing is a capitalised or ALL-CAPS word right before a small number: "GTA 6", "Gemini 3".
 */
export function themeTerms(title: string, generic: Iterable<string> = []): string[] {
  const skip = new Set([...generic].map((w) => stem(w.toLowerCase())));
  const terms = new Set<string>();
  const raw = title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  for (const w of raw.map((r) => (NO_FOLD.has(r) ? r : stem(r)))) {
    if (/^\d+$/.test(w)) continue;
    if (w.length < 3 && !(/\d/.test(w) && /\p{L}/u.test(w))) continue;
    if (STOP.has(w) || skip.has(w) || TITLE_FILLER.has(w) || FUNCTION_WORDS.has(w)) continue;
    terms.add(w);
  }
  const tokens = title.split(/[^\p{L}\p{N}.]+/u).map((t) => t.replace(/^\.+|\.+$/g, '')).filter(Boolean);
  for (let i = 0; i + 1 < tokens.length; i++) {
    const [name, num] = [tokens[i], tokens[i + 1]];
    if (!SMALL_NUMBER.test(num)) continue;
    const low = name.toLowerCase();
    if (NOT_A_NAME.has(low) || skip.has(stem(low))) continue;
    if (ALL_CAPS.test(name) || NAMED_CAP.test(name)) terms.add(`${low} ${num}`);
  }
  return [...terms];
}

/** Groups items by shared terms. A theme needs at least `minChannels` separate channels; the most channels come first, then the most views per day. */
export function buildThemes(items: ThemeItem[], opts: { generic?: Iterable<string>; minChannels?: number; limit?: number } = {}): Theme[] {
  const minChannels = opts.minChannels ?? 2;
  const byTerm = new Map<string, ThemeItem[]>();
  for (const it of items) {
    for (const t of themeTerms(it.title, opts.generic)) (byTerm.get(t) ?? byTerm.set(t, []).get(t)!).push(it);
  }
  const sum = (xs: ThemeItem[]) => xs.reduce((a, x) => a + x.perDay, 0);
  const candidates = [...byTerm.entries()]
    .map(([term, its]) => ({ term, items: its, channels: new Set(its.map((i) => i.channelKey)).size }))
    .filter((c) => c.channels >= minChannels)
    .sort((a, b) => b.channels - a.channels || sum(b.items) - sum(a.items) || b.term.length - a.term.length || a.term.localeCompare(b.term));

  const themes: Array<Theme & { ids: Set<string> }> = [];
  for (const c of candidates) {
    const ids = new Set(c.items.map((i) => i.ref));
    const twin = themes.find((t) => [...ids].filter((id) => t.ids.has(id)).length / ids.size >= SAME_THEME);
    if (twin) {
      if (twin.aliases.length < MAX_ALIASES) twin.aliases.push(c.term);
      continue;
    }
    const sorted = [...c.items].sort((a, b) => b.perDay - a.perDay);
    themes.push({ label: c.term, aliases: [], channels: c.channels, perDaySum: sum(c.items), best: sorted[0], items: sorted, ids });
  }
  return themes
    .sort((a, b) => b.channels - a.channels || b.perDaySum - a.perDaySum)
    .slice(0, opts.limit ?? 12)
    .map(({ ids: _ids, ...t }) => t);
}

/** The last 14 days' breakouts, chart outliers and network flags as theme items, one per video. */
export function themeItems(now: Date, minRatio = TRENDS_DEFAULTS.charts.minRatio): ThemeItem[] {
  const since = now.getTime() - THEME_DAYS * DAY;
  const db = getDb();
  const out = new Map<string, ThemeItem>();
  const add = (it: ThemeItem) => {
    if (Date.parse(it.publishedAt) >= since && !out.has(it.ref.slice(2))) out.set(it.ref.slice(2), it);
  };

  const sweeps = db.prepare(`SELECT id FROM sweeps WHERE status IN ('ok','partial') AND started_at >= ? ORDER BY id DESC`).all(new Date(since).toISOString()) as Array<{ id: number }>;
  for (const s of sweeps) {
    for (const b of sweepBreakouts(s.id)) {
      const publishedAt = `${b.uploadDate}T00:00:00Z`;
      add({ ref: `o:${b.videoId}`, channelKey: b.channelId || b.channel, channel: b.channel, title: b.title, views: b.views, perDay: viewsPerDay(b.views, publishedAt, now), publishedAt, from: 'sweep' });
    }
  }
  const charts = db.prepare(
    `SELECT DISTINCT video_id, channel_id, channel_title, title, views, published_at FROM chart_videos WHERE is_short = 0 AND ratio >= ?`,
  ).all(minRatio) as Array<{ video_id: string; channel_id: string; channel_title: string; title: string; views: number; published_at: string }>;
  for (const c of charts) {
    add({ ref: `v:${c.video_id}`, channelKey: c.channel_id, channel: c.channel_title, title: c.title, views: c.views, perDay: viewsPerDay(c.views, c.published_at, now), publishedAt: c.published_at, from: 'charts' });
  }
  for (const f of networkFlags(now)) {
    add({ ref: `v:${f.videoId}`, channelKey: f.channelId, channel: f.channelTitle, title: f.title, views: f.views, perDay: viewsPerDay(f.views, f.publishedAt, now), publishedAt: f.publishedAt, from: 'network' });
  }
  return [...out.values()];
}

/**
 * The words themes skip: the idea score's generic words and every word of the channel's own sweep searches (the
 * title formats). A breakout found by "for 100 days" always says "days", so those words count the searches, not a
 * trend. Discovery searches name topics, so their words stay.
 */
export function genericWords(sources?: Sources): string[] {
  const out: string[] = [];
  try {
    out.push(...loadIdeaConfig().genericWords.words);
  } catch {
    // no idea.yaml: the search words still apply
  }
  try {
    const s = sources ?? loadSources();
    for (const q of s.sweepQueries) out.push(...foldedWords(q));
  } catch {
    // no sources.yaml: generic words only
  }
  return [...new Set(out)];
}
