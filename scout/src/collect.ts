import { config, loadSources, type Sources } from './config.js';
import { getState, setState } from './db.js';
import { localHourMinute } from './time.js';
import { collectWatchlist } from './yt/watchlist.js';
import { collectDiscovery } from './yt/discovery.js';
import { collectCharts } from './yt/charts.js';
import { collectNetwork } from './yt/network.js';
import { refreshSignalSearches } from './yt/signal-searches.js';
import { genericWords } from './session/themes.js';
import { syncOwnUploads } from './yt/own.js';
import { syncOwnAnalytics } from './yt/analytics.js';
import { collectCommentRequests } from './yt/comments.js';
import { collectHn } from './hooks/hn.js';
import { collectReddit } from './hooks/reddit.js';
import { collectGithub } from './hooks/github.js';
import { collectReleases } from './hooks/releases.js';
import { collectHuggingface } from './hooks/huggingface.js';
import { collectEvents } from './events/events.js';
import { collectWikipedia } from './hooks/wikipedia.js';
import { collectGames } from './hooks/games.js';
import { collectSuggestions } from './hooks/suggest.js';
import { recordRun } from './out/health.js';

const DISCOVERY_GAP_H = 10;

export interface CollectResult {
  name: string;
  ok: boolean;
  error?: string;
}

/** Discovery runs about twice a day: from 06:00 local, at least 10h after the last one. */
export function discoveryDue(now: Date): boolean {
  if (localHourMinute(now, config.tz).h < 6) return false;
  const last = getState('last_discovery');
  return !last || now.getTime() - new Date(last).getTime() >= DISCOVERY_GAP_H * 3600_000;
}

async function settle(name: string, fn: (note: (n: string) => void) => Promise<unknown>, now: Date): Promise<CollectResult> {
  try {
    const notes: string[] = [];
    await fn((n) => notes.push(n));
    // A note on an ok run means partly down: the pack header shows it as "partial".
    recordRun(now, name, true, notes.join('; ') || undefined);
    return { name, ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error(`[collect] ${name} failed: ${error}`);
    recordRun(now, name, false, error);
    return { name, ok: false, error };
  }
}

/**
 * Every collector (the YouTube charts and channel network included), shared by the scheduled pass and the session scout, minus the ones the channel turns off (collectorsOff). Comments run after the others so they
 * read the outliers this pass just refreshed; analytics last, after own uploads are synced. Never throws; each result is recorded in `runs`.
 */
export async function collectAll(now: Date, sources: Sources = loadSources()): Promise<CollectResult[]> {
  const all: Array<[string, (note: (n: string) => void) => Promise<unknown>]> = [
    ['watchlist', () => collectWatchlist(now)],
    ['hn', () => collectHn(undefined, now)],
    ['reddit', (note) => collectReddit(undefined, { now, onNote: note })],
    ['github', () => collectGithub(now)],
    ['releases', () => collectReleases(undefined, now)],
    ['huggingface', () => collectHuggingface(undefined, now)],
    ['games', () => collectGames(now)],
    ['events', () => collectEvents(now)],
    ['wikipedia', () => collectWikipedia(undefined, now)],
    ['own', () => syncOwnUploads()],
    ['suggest', () => collectSuggestions(now)],
    ['charts', async (note) => {
      const c = await collectCharts(now, sources, note);
      if (c) console.error(`[charts] ${c.answered.length} charts, ${c.videos} videos, ${c.outliers} outliers, ${c.units} units`);
    }],
    ['network', async (note) => {
      const r = await collectNetwork(now, sources, note);
      if (r?.checked) console.error(`[network] ${r.checked} of ${r.members} channels checked, ${r.newVideos} new videos, ${r.flagged} flagged, ${r.units} units`);
    }],
  ];
  const off = new Set(sources.collectorsOff ?? []);
  const collectors = all.filter(([name]) => !off.has(name));
  if (discoveryDue(now)) {
    collectors.push(['discovery', () => collectDiscovery(now)]);
    setState('last_discovery', now.toISOString());
  }
  const results = await Promise.all(collectors.map(([name, fn]) => settle(name, fn, now)));
  // after the others, so the rising signals and themes it reads are this pass's; it only reads the scout's own data
  results.push(await settle('signal-searches', async () => refreshSignalSearches(now, sources, genericWords(sources)), now));
  results.push(await settle('comments', () => collectCommentRequests(now), now));
  // After `own`, so new uploads are known; quietly a no-op until the channel is signed in.
  results.push(await settle('analytics', () => syncOwnAnalytics(now), now));
  return results;
}
