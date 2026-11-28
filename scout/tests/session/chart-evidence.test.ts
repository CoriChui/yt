import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';
import { evidenceContext, resolveOutlierRef, resolveRef } from '../../src/session/evidence.js';

const NOW = new Date('2026-11-20T12:00:00Z');
let db: Db;
const chart = (id: string, ratio: number | null) =>
  db.prepare(`INSERT INTO chart_videos VALUES (?, 'US', '0', 1, 'UC1', 'Chan', 'Chart title', '2026-11-18T00:00:00Z', 70000, 600, 0, ?, '2026-11-20T10:00:00Z')`).run(id, ratio);

beforeEach(() => { db = freshDb(); });

describe('refs to videos seen only on the charts', () => {
  it('a v: ref resolves with its ratio, so a pitch can cite a chart outlier', () => {
    chart('hit', 8.44);
    expect(resolveRef('v:hit', NOW)).toMatchObject({ kind: 'video', ref: 'hit', ratio: 8.4, label: 'Chan: Chart title (70,000 views, on the charts)' });
    expect(resolveRef('v:nope', NOW)).toBeNull();
  });

  it('as packaging evidence it needs a breakout ratio', () => {
    chart('hit', 8.4);
    chart('plain', 1.2);
    chart('nobase', null);
    const ctx = evidenceContext(NOW);
    expect(resolveOutlierRef('v:hit', NOW, ctx)).toMatchObject({ ref: 'hit', ratio: 8.4 });
    expect(resolveOutlierRef('v:plain', NOW, ctx)).toBeNull();
    expect(resolveOutlierRef('v:nobase', NOW, ctx)).toBeNull();
  });
});
