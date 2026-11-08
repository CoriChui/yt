import Parser from 'rss-parser';
import { loadSources, type Sources } from '../config.js';
import { fetchText, saveAll, type Signal } from './types.js';

const MAX_AGE_H = 72;
const parser = new Parser();

export interface FeedItem { id: string; title: string; link: string; date: Date | null }

export async function readFeed(url: string): Promise<FeedItem[] | null> {
  const xml = await fetchText(url);
  if (!xml) return null;
  try {
    const feed = await parser.parseString(xml);
    return feed.items
      .filter((i) => i.link)
      .map((i) => ({
        id: String((i as { id?: string }).id ?? i.guid ?? i.link),
        title: i.title ?? '',
        link: i.link!,
        date: i.isoDate ? new Date(i.isoDate) : null,
      }));
  } catch {
    return null;
  }
}

export function isFresh(date: Date | null, now: Date): boolean {
  return !!date && now.getTime() - date.getTime() <= MAX_AGE_H * 3600_000;
}

/** AI lab and tool release feeds. Only items from the last 72h count; releases rise by recency. */
export async function collectReleases(sources: Sources = loadSources(), now = new Date()): Promise<Signal[]> {
  const out: Signal[] = [];
  let ok = 0;
  for (const f of sources.feeds) {
    const items = await readFeed(f.url);
    if (!items) continue;
    ok++;
    for (const it of items) {
      if (!isFresh(it.date, now)) continue;
      out.push({ id: `release:${it.link}`, source: 'release', url: it.link, title: `${f.name}: ${it.title}`, score: 1, tier: f.tier });
    }
  }
  if (sources.feeds.length && !ok) throw new Error('Releases: every feed failed');
  return saveAll(out, now);
}
