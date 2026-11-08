import { fetchJson, saveAll, type Signal } from './types.js';
import { isFresh, readFeed } from './releases.js';

/** Steam top sellers (score = 100 - position) and itch.io featured games from the last 72h. */
export async function collectGames(now = new Date()): Promise<Signal[]> {
  const out: Signal[] = [];
  const steam = await fetchJson<{ top_sellers?: { items?: Array<{ id: number; name: string }> } }>(
    'https://store.steampowered.com/api/featuredcategories?cc=us&l=english',
  );
  const seen = new Set<number>();
  for (const [i, g] of (steam?.top_sellers?.items ?? []).entries()) {
    if (seen.has(g.id)) continue;
    seen.add(g.id);
    out.push({ id: `steam:${g.id}`, source: 'steam', url: `https://store.steampowered.com/app/${g.id}`, title: g.name, score: 100 - i });
  }
  const itch = await readFeed('https://itch.io/feed/featured.xml');
  for (const it of itch ?? []) {
    if (!isFresh(it.date, now)) continue;
    out.push({ id: `itch:${it.link}`, source: 'itch', url: it.link, title: it.title, score: 1 });
  }
  if (!steam && !itch) throw new Error('Games: Steam and itch.io both failed');
  return saveAll(out, now);
}
