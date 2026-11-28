import Parser from 'rss-parser';
import { loadSources, type Sources } from '../config.js';
import { saveAll, UA, type Signal } from './types.js';

const parser = new Parser({ customFields: { item: [['category', 'category', { keepArray: true }]] } });

type Cat = string | { $?: { term?: string } };

function subOf(item: { category?: Cat[]; link?: string }): string | null {
  for (const c of item.category ?? []) {
    const term = typeof c === 'string' ? c : c?.$?.term;
    if (term && term !== 'multi') return term;
  }
  return item.link?.match(/\/r\/([^/]+)\//)?.[1] ?? null;
}

/**
 * Hot posts for all configured subreddits. Reddit's public JSON answers 403 without OAuth, and the hot RSS
 * allows one unauthenticated request per minute per IP (the second one gets 429). So this makes ONE request
 * to the combined feed /r/a+b+c/hot/.rss and ranks posts inside each subreddit. The RSS has no vote counts:
 * score = 26 - position within its subreddit (25 for the top post). Subreddits with no posts go to `onNote`;
 * the collector only throws when the whole request fails.
 */
export async function collectReddit(
  sources: Sources = loadSources(),
  opts: { now?: Date; onNote?: (note: string) => void } = {},
): Promise<Signal[]> {
  const now = opts.now ?? new Date();
  if (!sources.subreddits.length) return saveAll([], now);

  const url = `https://www.reddit.com/r/${sources.subreddits.join('+')}/hot/.rss?limit=100`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new Error('Reddit unreachable (network or timeout)');
  }
  if (res.status === 429) throw new Error('Reddit rate limited (429), one request per minute per IP');
  if (res.status === 403) throw new Error('Reddit blocked the request (403), login needed');
  if (res.status === 404) {
    throw new Error('Reddit answered HTTP 404: Reddit shut its RSS feeds on 2026-11-13; add reddit to collectorsOff in sources.yaml');
  }
  if (!res.ok) throw new Error(`Reddit answered HTTP ${res.status}`);

  let items: Array<{ id: string; link: string; title: string; category?: Cat[]; guid?: string }>;
  try {
    const feed = await parser.parseString(await res.text());
    items = feed.items.map((i) => ({ ...i, id: String((i as { id?: string }).id ?? i.guid ?? i.link), link: i.link ?? '', title: i.title ?? '' }));
  } catch {
    throw new Error('Reddit feed unreadable');
  }

  const wanted = new Map(sources.subreddits.map((s) => [s.toLowerCase(), s]));
  const seen = new Map<string, number>();
  const out: Signal[] = [];
  for (const it of items) {
    const sub = subOf(it)?.toLowerCase();
    if (!sub || !wanted.has(sub) || !it.link) continue;
    const pos = seen.get(sub) ?? 0;
    seen.set(sub, pos + 1);
    if (pos >= 25) continue;
    out.push({ id: `reddit:${sub}:${it.id}`, source: 'reddit', url: it.link, title: it.title, score: 25 - pos });
  }
  const missing = sources.subreddits.filter((s) => !seen.has(s.toLowerCase()));
  if (!out.length) throw new Error('Reddit feed had no posts for any subreddit');
  if (missing.length) opts.onNote?.(`no posts from ${missing.map((s) => `r/${s}`).join(', ')}`);
  return saveAll(out, now);
}
