import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { freshDb } from '../helpers.js';
import { getDb } from '../../src/db.js';
import { runSample, sampleConfig, toNicheVideo, winnersForImport } from '../../src/idea/sample.js';

const NOW = new Date('2026-11-10T12:00:00Z');
let dir: string;

const raw = (i: number, views: number, extra: Record<string, unknown> = {}) => ({
  id: `v${i}`, title: `T ${i}`, channel: `C${i}`, channel_id: `ch${i}`, view_count: views, duration: 600,
  queries: ['q'], channelMedian: 1000, score: views / 1000, followers: 5000, upload_date: '20260901',
  like_count: 40, comment_count: 4, ...extra,
});

beforeEach(() => {
  freshDb();
  dir = mkdtempSync(join(tmpdir(), 'idea-sample-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('sampleConfig', () => {
  it('asks the finder for every result: no view floor, no thumbnails', () => {
    expect(sampleConfig(['a b'], '/x', '/c')).toEqual({
      queries: ['a b'], out: '/x', cache: '/c', perQuery: 40, minViews: 0, minDurationSec: 180, top: 1000, thumbs: false,
    });
  });
});

describe('toNicheVideo', () => {
  it('maps a finder row', () => {
    expect(toNicheVideo(raw(1, 30000))).toEqual({
      id: 'v1', title: 'T 1', channel: 'C1', channelId: 'ch1', subs: 5000, views: 30000, durationS: 600,
      uploadDate: '2026-09-01', likes: 40, comments: 4, channelMedian: 1000, score: 30, queries: ['q'],
    });
  });
  it('keeps hidden subscriber counts and missing likes as null', () => {
    const v = toNicheVideo(raw(2, 500, { followers: null, like_count: undefined, comment_count: undefined, upload_date: undefined }))!;
    expect(v.subs).toBeNull();
    expect(v.likes).toBeNull();
    expect(v.comments).toBeNull();
    expect(v.uploadDate).toBeNull();
    expect(toNicheVideo(raw(3, 500, { followers: 0 }))!.subs).toBeNull();
  });
  it('drops a row without views or a channel median', () => {
    expect(toNicheVideo(raw(4, 500, { channelMedian: undefined }))).toBeNull();
    expect(toNicheVideo({ id: 'x' })).toBeNull();
  });
});

describe('winnersForImport', () => {
  it('keeps the old finder filter: 20k+ views, at most 40', () => {
    const rows = Array.from({ length: 100 }, (_, i) => raw(i, i % 2 ? 50000 : 900));
    const w = winnersForImport(rows) as Array<{ view_count: number }>;
    expect(w.length).toBe(40);
    expect(w.every((r) => r.view_count >= 20000)).toBe(true);
  });
});

describe('runSample', () => {
  it('runs the finder once, returns every video and imports only the winners', async () => {
    const run = async (cfgPath: string) => {
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf8')) as { out: string; minViews: number };
      expect(cfg.minViews).toBe(0);
      writeFileSync(join(cfg.out, 'outliers.json'), JSON.stringify([raw(1, 90000), raw(2, 3000), raw(3, 800)]));
    };
    const r = await runSample(['q one', 'q two'], dir, NOW, run);
    expect(r.error).toBeUndefined();
    expect(r.videos.map((v) => v.id)).toEqual(['v1', 'v2', 'v3']);
    const n = (getDb().prepare('SELECT COUNT(*) AS n FROM packaging_outliers').get() as { n: number }).n;
    expect(n).toBe(1);
    expect(dirname(join(dir, 'finder', 'config.json'))).toBe(join(dir, 'finder'));
  });
  it('a finder that finds nothing is a failure, not an empty niche', async () => {
    const run = async (cfgPath: string) => {
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf8')) as { out: string };
      writeFileSync(join(cfg.out, 'outliers.json'), '[]');
    };
    expect(await runSample(['q'], dir, NOW, run)).toEqual({ videos: [], error: 'the finder found no videos (yt-dlp offline or blocked?)' });
  });
  it('a failed finder gives no videos and the reason', async () => {
    const r = await runSample(['q'], dir, NOW, async () => {
      throw new Error('outlier finder exited with code 1');
    });
    expect(r).toEqual({ videos: [], error: 'outlier finder exited with code 1' });
  });
  it('a sample where most videos have no upload date fails and names the cause from the finder', async () => {
    const run = async (cfgPath: string) => {
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf8')) as { out: string };
      const rows = Array.from({ length: 10 }, (_, i) => raw(i, 3000, i < 2 ? {} : { upload_date: undefined }));
      writeFileSync(join(cfg.out, 'outliers.json'), JSON.stringify(rows));
      writeFileSync(join(cfg.out, 'detail-problems.json'), JSON.stringify({ failed: 8, total: 10, reason: 'Sign in to confirm you are not a bot' }));
    };
    const r = await runSample(['q'], dir, NOW, run);
    expect(r.videos).toEqual([]);
    expect(r.error).toBe('8 of 10 videos have no upload date: Sign in to confirm you are not a bot (YouTube is limiting this connection; wait and run idea-gather again, cached videos are kept)');
  });
  it('without a reason from the finder it still fails and says how many are undated', async () => {
    const run = async (cfgPath: string) => {
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf8')) as { out: string };
      writeFileSync(join(cfg.out, 'outliers.json'), JSON.stringify(Array.from({ length: 4 }, (_, i) => raw(i, 3000, { upload_date: undefined }))));
    };
    const r = await runSample(['q'], dir, NOW, run);
    expect(r.error).toMatch(/^4 of 4 videos have no upload date: the finder gave no reason/);
  });
  it('a few undated videos are fine', async () => {
    const run = async (cfgPath: string) => {
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf8')) as { out: string };
      writeFileSync(join(cfg.out, 'outliers.json'), JSON.stringify(Array.from({ length: 10 }, (_, i) => raw(i, 3000, i < 2 ? { upload_date: undefined } : {}))));
    };
    const r = await runSample(['q'], dir, NOW, run);
    expect(r.error).toBeUndefined();
    expect(r.videos).toHaveLength(10);
  });
});
