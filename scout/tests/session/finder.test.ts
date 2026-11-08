import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { freshDb } from '../helpers.js';
import { finderCommand, findOutliers, querySlug, runFinder } from '../../src/session/finder.js';
import { packagingOutlier } from '../../src/session/outliers.js';

const NOW = new Date('2026-11-07T12:00:00Z');
let dir: string;

const row = (id: string, queries: string[]) => ({
  id, title: `T ${id}`, channel: 'C', view_count: 90000, channelMedian: 3000, score: 30, queries, upload_date: '20261001',
});
/** A stand-in finder: writes outliers.json next to the config, tagged with the config's queries. */
const fakeFinder = (ids: Record<string, string[]>) => async (cfgPath: string) => {
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8')) as { queries: string[] };
  const q = cfg.queries[0];
  if (!(q in ids)) throw new Error(`outlier finder exited with code 1`);
  writeFileSync(join(dirname(cfgPath), 'outliers.json'), JSON.stringify(ids[q].map((id) => row(id, cfg.queries))));
};

beforeEach(() => {
  freshDb();
  dir = mkdtempSync(join(tmpdir(), 'finder-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('findOutliers', () => {
  it('runs the finder once per query in its own folder and imports each result tagged with its query', async () => {
    const seen: string[] = [];
    const run = fakeFinder({ 'ai horror game': ['h1', 'h2'], 'legacy codebase ai': ['l1'] });
    const res = await findOutliers(['ai horror game', 'legacy codebase ai'], NOW, async (p: string) => { seen.push(p); await run(p); }, dir);
    expect(res).toEqual([
      { query: 'ai horror game', folder: join(dir, 'finder', 'ai-horror-game'), count: 2 },
      { query: 'legacy codebase ai', folder: join(dir, 'finder', 'legacy-codebase-ai'), count: 1 },
    ]);
    expect(JSON.parse(readFileSync(seen[0], 'utf8'))).toEqual({
      perQuery: 20, channelSample: 30, minViews: 20000, minDurationSec: 180, top: 40, out: '.', queries: ['ai horror game'],
    });
    expect(packagingOutlier('h1')).toMatchObject({ queries: ['ai horror game'], source: 'ai-horror-game' });
    expect(packagingOutlier('l1')?.source).toBe('legacy-codebase-ai');
  });

  it('reports a failed query and goes on with the rest', async () => {
    const res = await findOutliers(['broken', 'ok'], NOW, fakeFinder({ ok: ['k1'] }), dir);
    expect(res[0]).toMatchObject({ query: 'broken', count: 0, error: 'outlier finder exited with code 1' });
    expect(res[1]).toMatchObject({ query: 'ok', count: 1 });
  });

  it('never imports a result left over from an earlier run', async () => {
    const folder = join(dir, 'finder', 'broken');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'outliers.json'), JSON.stringify([row('stale', ['broken'])]));
    const [r] = await findOutliers(['broken'], NOW, fakeFinder({}), dir);
    expect(r.error).toBeDefined();
    expect(packagingOutlier('stale')).toBeNull();
    expect(existsSync(join(folder, 'outliers.json'))).toBe(false);
  });

  it('needs at least one query', async () => {
    await expect(findOutliers([' '], NOW, fakeFinder({}), dir)).rejects.toThrow('usage');
  });
});

describe('querySlug and finderCommand', () => {
  it('makes a folder name from any query', () => {
    expect(querySlug('  AI Horror Game!! ')).toBe('ai-horror-game');
    expect(querySlug('ゲーム')).toMatch(/^query-[0-9a-f]{8}$/);
    expect(querySlug('ゲーム')).not.toBe(querySlug('アニメ'));
  });

  it('runs the command OUTLIER_FINDER names, with any words after the first as leading arguments', () => {
    expect(finderCommand({ OUTLIER_FINDER: '/x/outliers' })).toEqual(['/x/outliers']);
    expect(finderCommand({ OUTLIER_FINDER: '  yt   outliers ' })).toEqual(['yt', 'outliers']);
  });

  it('expands a leading ~ to the home folder, since the finder is started without a shell', () => {
    expect(finderCommand({ OUTLIER_FINDER: '~/bin/outliers', HOME: '/Users/me' })).toEqual(['/Users/me/bin/outliers']);
  });

  it('says how to set OUTLIER_FINDER when it is missing, instead of guessing a path', () => {
    expect(() => finderCommand({})).toThrow(/OUTLIER_FINDER is not set.*\.env/);
    expect(() => finderCommand({ OUTLIER_FINDER: ' ' })).toThrow(/OUTLIER_FINDER is not set/);
  });

  it('reports a missing finder as a failed query, not a crash', async () => {
    const res = await findOutliers(['q'], NOW, (cfg) => runFinder(cfg, {}), dir);
    expect(res[0].error).toMatch(/OUTLIER_FINDER is not set/);
  });
});
