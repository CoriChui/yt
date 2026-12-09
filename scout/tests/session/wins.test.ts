import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';
import { packagingWins, winsReport, winsPackLines, rateBetween, LIFT_WIN, MIN_SNAPS } from '../../src/session/wins.js';

const PUB = new Date('2026-11-01T00:00:00Z');
const H = 3600_000;
const tAt = (ageH: number) => new Date(PUB.getTime() + ageH * H);
const NOW = tAt(24 * 12);
let db: Db;

const TAU = 72;
/** Cumulative views of a video that follows the channel's decay curve: the rate falls off as exp(-age/72h). */
const curve = (k: number) => (a: number) => k * (1 - Math.exp(-a / TAU));

function addVideo(id: string, over: { channel?: string; short?: number; published?: Date } = {}) {
  db.prepare(`INSERT INTO videos (id, channel_id, title, published_at, track_until, is_short) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(id, over.channel ?? 'UC1', `title ${id}`, (over.published ?? PUB).toISOString(), tAt(24 * 14).toISOString(), over.short ?? 0);
}
/** A snapshot every `step` hours from age 6h to `until`. */
function snaps(id: string, views: (ageH: number) => number, until = 24 * 11, step = 6) {
  const ins = db.prepare(`INSERT INTO snapshots (video_id, at, views, likes, comments) VALUES (?, ?, ?, 0, 0)`);
  for (let a = 6; a <= until; a += step) ins.run(id, tAt(a).toISOString(), Math.round(views(a)));
}
function change(id: string, ageH: number, over: Record<string, unknown> = {}) {
  const row = { kind: 'title', old_title: 'Old', new_title: 'New', old_thumb_url: null, new_thumb_url: null, ...over };
  db.prepare(`INSERT INTO packaging_changes (video_id, at, prev_at, kind, old_title, new_title, old_thumb_url, new_thumb_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, tAt(ageH).toISOString(), tAt(ageH - 6).toISOString(), row.kind, row.old_title, row.new_title, row.old_thumb_url, row.new_thumb_url);
}
/** Four peers on the same channel that follow the curve. */
function peers(n = 4) {
  for (let i = 0; i < n; i++) {
    addVideo(`p${i}`);
    snaps(`p${i}`, curve(20000 + i * 3000));
  }
}
/** A video on the curve until `ageH`, then `boost` times the usual rate. */
function boosted(id: string, ageH: number, boost: number, k = 20000) {
  addVideo(id);
  const c = curve(k);
  snaps(id, (a) => (a <= ageH ? c(a) : c(ageH) + boost * (c(a) - c(ageH))));
}

beforeEach(() => {
  db = freshDb();
});

describe('rateBetween', () => {
  const s = [{ t: 0, views: 0 }, { t: 10 * H, views: 100 }, { t: 20 * H, views: 300 }];
  it('interpolates views between snapshots and returns views per hour', () => {
    expect(rateBetween(s, 5 * H, 15 * H)).toBeCloseTo(15); // 50 views at 5h, 200 at 15h
  });
  it('is null outside the data', () => {
    expect(rateBetween(s, -5 * H, 10 * H)).toBeNull();
    expect(rateBetween(s, 10 * H, 30 * H)).toBeNull();
  });
});

describe('packagingWins', () => {
  it('flags a clear win: rate doubled against peers that decayed as usual', () => {
    peers();
    boosted('v1', 96, 2);
    change('v1', 96);
    const [w] = packagingWins(NOW);
    expect(w.verdict).toBe('win');
    expect(w.lift).toBeGreaterThan(LIFT_WIN);
    expect(w.lift).toBeCloseTo(2, 0);
    expect(w.peers).toBe(4);
    expect(w.before!.rate).toBeGreaterThan(w.after!.rate); // raw views/hour fell: decay hides the win
  });

  it('does not call decay a loss: no boost means flat even though views per hour fell', () => {
    peers();
    boosted('v1', 96, 1);
    change('v1', 96);
    const [w] = packagingWins(NOW);
    expect(w.verdict).toBe('flat');
    expect(w.after!.rate).toBeLessThan(w.before!.rate);
    expect(w.lift).toBeCloseTo(1, 1);
  });

  it('flags a loss when the rate fell far faster than the peers', () => {
    peers();
    boosted('v1', 96, 0.3);
    change('v1', 96);
    expect(packagingWins(NOW)[0].verdict).toBe('loss');
  });

  it('says too small with fewer than 3 peers, and gives no verdict', () => {
    peers(2);
    boosted('v1', 96, 2);
    change('v1', 96);
    const [w] = packagingWins(NOW);
    expect(w.verdict).toBe('too-small');
    expect(w.note).toMatch(/peer/);
    expect(w.lift).toBeNull();
  });

  it('says too small when the after side has too few snapshots', () => {
    peers();
    addVideo('v1');
    snaps('v1', curve(20000), 96 + 6 * (MIN_SNAPS - 2)); // only 2 readings after the change
    change('v1', 96);
    const [w] = packagingWins(NOW);
    expect(w.verdict).toBe('too-small');
    expect(w.note).toMatch(/after/);
  });

  it('says too small when the video earned almost nothing before the change', () => {
    peers();
    addVideo('v1');
    snaps('v1', (a) => curve(40)(a));
    change('v1', 96);
    expect(packagingWins(NOW)[0].verdict).toBe('too-small');
  });

  it('peers of the other kind (Shorts against long) are not used', () => {
    for (let i = 0; i < 4; i++) {
      addVideo(`s${i}`, { short: 1 });
      snaps(`s${i}`, curve(20000));
    }
    boosted('v1', 96, 2);
    change('v1', 96);
    expect(packagingWins(NOW)[0].peers).toBe(0);
  });

  it('stops the windows at a neighbouring change', () => {
    peers();
    boosted('v1', 96, 2);
    change('v1', 60);
    change('v1', 96);
    const rows = packagingWins(NOW);
    const second = rows.find((r) => r.at === tAt(96).toISOString())!;
    expect(second.before!.fromAge).toBeGreaterThanOrEqual(60);
  });

  it('carries the old and new title and thumbnail urls and the age at the change', () => {
    peers();
    boosted('v1', 96, 2);
    change('v1', 96, { kind: 'both', old_thumb_url: 'u1', new_thumb_url: 'u2' });
    const [w] = packagingWins(NOW);
    expect(w).toMatchObject({ videoId: 'v1', kind: 'both', oldTitle: 'Old', newTitle: 'New', oldThumbUrl: 'u1', newThumbUrl: 'u2' });
    expect(w.ageDays).toBeCloseTo(4, 1);
  });

  it('returns nothing when there are no changes', () => {
    expect(packagingWins(NOW)).toEqual([]);
  });
});

describe('reports', () => {
  it('the text report names verdicts, the lift and the sample limits, with no em-dashes', () => {
    peers();
    boosted('v1', 96, 2);
    change('v1', 96);
    boosted('v2', 96, 2);
    db.prepare(`UPDATE snapshots SET views = views`).run();
    const text = winsReport(packagingWins(NOW), NOW);
    expect(text).toMatch(/win/);
    expect(text).toMatch(/v1/);
    expect(text).toMatch(/2\.0x|1\.9x|2\.1x/);
    expect(text).not.toContain('—');
  });
  it('says plainly when there is nothing yet', () => {
    expect(winsReport([], NOW)).toMatch(/no title or thumbnail change/i);
  });
  it('the pack lines list only wins and losses, and say how many were too small', () => {
    peers();
    boosted('v1', 96, 2);
    change('v1', 96);
    addVideo('v9');
    snaps('v9', curve(20000), 100);
    change('v9', 96);
    const lines = winsPackLines(packagingWins(NOW));
    expect(lines.some((l) => l.includes('v1') && l.includes('win'))).toBe(true);
    expect(lines.join('\n')).not.toContain('v9');
    expect(lines.join('\n')).toMatch(/1 more change.* too small/);
  });
});
