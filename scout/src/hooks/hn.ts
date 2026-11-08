import { loadSources, type Sources } from '../config.js';
import { fetchJson, saveAll, type Signal } from './types.js';

interface Hit { objectID: string; title?: string; url?: string | null; points?: number }

const API = 'https://hn.algolia.com/api/v1';

function toSignal(h: Hit): Signal {
  return {
    id: `hn:${h.objectID}`,
    source: 'hn',
    url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
    title: h.title ?? '',
    score: h.points ?? 0,
  };
}

/** Front page plus Show HN posts from the last 48h above the points floor. */
export async function collectHn(sources: Sources = loadSources(), now = new Date()): Promise<Signal[]> {
  const since = Math.floor(now.getTime() / 1000) - 48 * 3600;
  const front = await fetchJson<{ hits?: Hit[] }>(`${API}/search?tags=front_page&hitsPerPage=50`);
  const show = await fetchJson<{ hits?: Hit[] }>(
    `${API}/search_by_date?tags=show_hn&numericFilters=points>=${sources.hnMinPoints},created_at_i>${since}&hitsPerPage=50`,
  );
  if (!front && !show) throw new Error('HN: both requests failed');
  const seen = new Set<string>();
  const out: Signal[] = [];
  for (const h of [...(front?.hits ?? []), ...(show?.hits ?? [])]) {
    if (!h.objectID || seen.has(h.objectID)) continue;
    seen.add(h.objectID);
    out.push(toSignal(h));
  }
  return saveAll(out, now);
}
