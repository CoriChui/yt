import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb, jsonResponse, stubFetch } from '../helpers.js';
import type { Db } from '../../src/db.js';
import { upsertSignal } from '../../src/hooks/types.js';
import { collectHn } from '../../src/hooks/hn.js';
import { collectReddit } from '../../src/hooks/reddit.js';
import { collectGithub } from '../../src/hooks/github.js';
import { collectReleases } from '../../src/hooks/releases.js';
import { collectGames } from '../../src/hooks/games.js';
import type { Sources } from '../../src/config.js';

const NOW = new Date('2026-11-04T12:00:00Z');
const sources: Sources = {
  discoveryQueries: [],
  sweepQueries: [],
  subreddits: ['gamedev', 'singularity'],
  feeds: [{ name: 'Lab', url: 'https://lab.example/rss', tier: 'top' }],
  hnMinPoints: 100,
};
const rss = (items: Array<{ title: string; link: string; date: string }>) =>
  new Response(`<?xml version="1.0"?><rss version="2.0"><channel><title>f</title>${items
    .map((i) => `<item><title>${i.title}</title><link>${i.link}</link><pubDate>${new Date(i.date).toUTCString()}</pubDate></item>`)
    .join('')}</channel></rss>`, { status: 200 });

let db: Db;
beforeEach(() => { db = freshDb(); });

describe('collectors', () => {
  it('hn maps front page and show hn hits', async () => {
    stubFetch(
      jsonResponse({ hits: [{ objectID: '1', title: 'A', url: 'https://a', points: 300 }] }),
      jsonResponse({ hits: [{ objectID: '2', title: 'Show HN: B', url: null, points: 150 }] }),
    );
    const s = await collectHn(sources, NOW);
    expect(s.map((x) => x.id)).toEqual(['hn:1', 'hn:2']);
    expect(s[1].url).toBe('https://news.ycombinator.com/item?id=2');
  });

  const entry = (sub: string, id: string, title: string) =>
    `<entry><id>t3_${id}</id><title>${title}</title><category term="${sub}" label="r/${sub}"/><link href="https://www.reddit.com/r/${sub}/comments/${id}/x/"/><updated>2026-11-04T10:00:00+00:00</updated></entry>`;
  const atom = (...entries: string[]) => new Response(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>r</title>${entries.join('')}</feed>`, { status: 200 });

  // Reddit allows one unauthenticated request per minute per IP (429 on the second), so all subs go in one multireddit request.
  it('reddit asks once for all subreddits and ranks posts inside each subreddit', async () => {
    const f = stubFetch(atom(entry('singularity', 'p1', 'First'), entry('gamedev', 'g1', 'G one'), entry('singularity', 'p2', 'Second')));
    const s = await collectReddit(sources, { now: NOW });
    expect(f).toHaveBeenCalledTimes(1);
    expect(String((f.mock.calls as unknown as string[][])[0][0])).toContain('/r/gamedev+singularity/hot/.rss');
    expect(s.map((x) => [x.id, x.score])).toEqual([
      ['reddit:singularity:t3_p1', 25], ['reddit:gamedev:t3_g1', 25], ['reddit:singularity:t3_p2', 24],
    ]);
  });

  it('reddit says rate limited on a 429', async () => {
    stubFetch(new Response('slow down', { status: 429 }));
    await expect(collectReddit(sources, { now: NOW })).rejects.toThrow(/rate limited \(429\).*one request per minute/i);
  });

  it('reddit says the feeds were shut down on a 404 and how to turn the collector off', async () => {
    stubFetch(new Response('Not Found', { status: 404 }));
    await expect(collectReddit(sources, { now: NOW })).rejects.toThrow(/HTTP 404.*shut its RSS feeds on 2026-11-13.*collectorsOff/i);
  });

  it('reddit says blocked on a 403 and unreadable on a bad body', async () => {
    stubFetch(new Response('no', { status: 403 }));
    await expect(collectReddit(sources, { now: NOW })).rejects.toThrow(/blocked the request \(403\)/i);
    stubFetch(new Response('<html>nope</html>', { status: 200 }));
    await expect(collectReddit(sources, { now: NOW })).rejects.toThrow(/unreadable/i);
  });

  it('reddit reports subreddits that gave no posts as a partial note', async () => {
    stubFetch(atom(entry('singularity', 'p1', 'First')));
    const notes: string[] = [];
    const s = await collectReddit(sources, { now: NOW, onNote: (n) => notes.push(n) });
    expect(s).toHaveLength(1);
    expect(notes).toEqual(['no posts from r/gamedev']);
  });

  it('github maps fresh repos by stars', async () => {
    stubFetch(jsonResponse({ items: [{ id: 9, full_name: 'o/r', html_url: 'https://github.com/o/r', stargazers_count: 1200, description: 'd' }] }));
    const s = await collectGithub(NOW);
    expect(s[0]).toMatchObject({ id: 'github:9', score: 1200, source: 'github' });
  });

  it('releases keep only items from the last 72h and carry the tier', async () => {
    stubFetch(rss([
      { title: 'New model', link: 'https://lab.example/new', date: '2026-11-04T08:00:00Z' },
      { title: 'Old post', link: 'https://lab.example/old', date: '2026-10-01T08:00:00Z' },
    ]));
    const s = await collectReleases(sources, NOW);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ id: 'release:https://lab.example/new', tier: 'top', score: 1 });
  });

  it('games map steam top sellers by position and itch featured', async () => {
    stubFetch(
      jsonResponse({ top_sellers: { items: [{ id: 10, name: 'G1' }, { id: 20, name: 'G2' }] } }),
      rss([{ title: 'Itch game', link: 'https://x.itch.io/g', date: '2026-11-04T01:00:00Z' }]),
    );
    const s = await collectGames(NOW);
    expect(s.map((x) => [x.id, x.score])).toEqual([['steam:10', 100], ['steam:20', 99], ['itch:https://x.itch.io/g', 1]]);
  });

  it('upsert keeps the first first_seen', () => {
    const sig = { id: 'hn:1', source: 'hn' as const, url: 'u', title: 't', score: 1 };
    upsertSignal(sig, new Date('2026-11-01T00:00:00Z'));
    upsertSignal({ ...sig, score: 5 }, NOW);
    const row = db.prepare(`SELECT first_seen, last_seen, score FROM signals WHERE id='hn:1'`).get() as Record<string, unknown>;
    expect(row).toEqual({ first_seen: '2026-11-01T00:00:00.000Z', last_seen: NOW.toISOString(), score: 5 });
  });
});
