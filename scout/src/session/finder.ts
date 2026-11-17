import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { dataDir as defaultDataDir } from '../channel.js';
import { importOutliers } from './outliers.js';

/**
 * `just find-outliers`: runs the outlier finder named by OUTLIER_FINDER once per query and imports each result, so a pitch
 * can cite a video found by the search it competes in.
 */

/** Runs the finder on one config file; rejects when it fails. */
export type FinderRun = (configPath: string) => Promise<void>;

export interface FinderResult {
  query: string;
  folder: string;
  count: number;
  error?: string;
}

/** The finder's own defaults (nes-rebuild docs/how-to/find-outlier-videos.md), one query per run. */
const CONFIG = { perQuery: 20, channelSample: 30, minViews: 20000, minDurationSec: 180, top: 40, out: '.' };

/**
 * The finder command from OUTLIER_FINDER: a path, or a command with leading words ("yt outliers"). No default,
 * because a path relative to this repo stops being right once the repo moves.
 */
export function finderCommand(env: Record<string, string | undefined> = process.env): string[] {
  const home = env.HOME ?? homedir();
  const words = (env.OUTLIER_FINDER ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w === '~' || w.startsWith('~/') ? home + w.slice(1) : w));
  if (!words.length) {
    throw new Error(
      'OUTLIER_FINDER is not set: add it to the scout .env, e.g. OUTLIER_FINDER=~/Desktop/web/youtube/nes-rebuild/tools/bin/outliers',
    );
  }
  return words;
}

export function querySlug(query: string): string {
  const s = query.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return s || `query-${createHash('sha1').update(query).digest('hex').slice(0, 8)}`;
}

export const runFinder = (configPath: string, env: Record<string, string | undefined> = process.env): Promise<void> =>
  new Promise((resolve, reject) => {
    const [bin, ...lead] = finderCommand(env);
    const p = spawn(bin, [...lead, 'search', configPath], { stdio: 'inherit' });
    p.on('error', (e) => reject(new Error(`outlier finder did not start (${bin}): ${e.message}`)));
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`outlier finder exited with code ${code}`))));
  });

export async function findOutliers(
  queries: string[],
  now: Date,
  run: FinderRun = runFinder,
  dataDir = defaultDataDir(),
): Promise<FinderResult[]> {
  const list = queries.map((q) => q.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!list.length) throw new Error('usage: --find-outliers <query>...');
  const results: FinderResult[] = [];
  for (const query of list) {
    const folder = join(dataDir, 'finder', querySlug(query));
    const result = join(folder, 'outliers.json');
    mkdirSync(folder, { recursive: true });
    // A failed run must not import what an earlier run left behind.
    rmSync(result, { force: true });
    const cfg = join(folder, 'config.json');
    writeFileSync(cfg, `${JSON.stringify({ ...CONFIG, queries: [query] }, null, 2)}\n`);
    try {
      await run(cfg);
      const count = importOutliers(JSON.parse(readFileSync(result, 'utf8')), basename(folder), now);
      results.push({ query, folder, count });
    } catch (e) {
      results.push({ query, folder, count: 0, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return results;
}
