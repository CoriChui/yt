import { loadSources, type Sources } from '../config.js';
import { saveAll, type Signal } from './types.js';
import { readFeed } from './releases.js';

/**
 * Hot posts per subreddit. Reddit's public JSON answers 403 without OAuth, so this reads the hot RSS,
 * which has no vote counts: score = 26 - position (25 for the top post). A failing subreddit is skipped.
 */
export async function collectReddit(
  sources: Sources = loadSources(),
  opts: { delayMs?: number; now?: Date } = {},
): Promise<Signal[]> {
  const now = opts.now ?? new Date();
  const delay = opts.delayMs ?? 5000;
  const out: Signal[] = [];
  let ok = 0;
  for (const [i, sub] of sources.subreddits.entries()) {
    if (i > 0 && delay) await new Promise((r) => setTimeout(r, delay));
    const items = await readFeed(`https://www.reddit.com/r/${sub}/hot/.rss?limit=25`);
    if (!items) continue;
    ok++;
    for (const [pos, it] of items.slice(0, 25).entries()) {
      out.push({
        id: `reddit:${sub.toLowerCase()}:${it.id}`,
        source: 'reddit',
        url: it.link,
        title: it.title,
        score: 25 - pos,
      });
    }
  }
  if (sources.subreddits.length && !ok) throw new Error('Reddit: every subreddit failed');
  return saveAll(out, now);
}
