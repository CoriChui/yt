import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadIdeaConfig } from '../../src/idea/config.js';
import { appendLedger, latestScore, ledgerFile, pickedIds, readLedger, recordPick, configVersion, type LedgerRow } from '../../src/idea/ledger.js';

const NOW = new Date('2026-11-10T12:00:00Z');
let dir: string;
let file: string;

const score = (pitchId: string, at: string, total: number): LedgerRow => ({
  type: 'score', at, pitchId, slug: 'timer', report: '/r/report.html', total, partial: false,
  parts: [{ key: 'demand', score: 60, weight: 20 }], configVersion: 'abcd1234',
  outlook: { views: { low: 1, high: 2 }, subs: null, confidence: { n: 1, widthX: 2, checked: 0, low: true, notes: [] } },
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'idea-ledger-'));
  file = join(dir, 'forecasts.jsonl');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('the forecast ledger', () => {
  it('lives in the data folder', () => {
    expect(ledgerFile('/d')).toBe('/d/forecasts.jsonl');
  });
  it('round-trips rows and skips a broken line', () => {
    appendLedger(score('p1', '2026-11-01T00:00:00Z', 60), file);
    appendFileSync(file, '{not json\n');
    appendLedger(score('p1', '2026-11-02T00:00:00Z', 70), file);
    const rows = readLedger(file);
    expect(rows.length).toBe(2);
    expect(latestScore('p1', rows)?.total).toBe(70);
    expect(latestScore('p2', rows)).toBeNull();
  });
  it('a missing file reads as empty', () => {
    expect(readLedger(join(dir, 'none.jsonl'))).toEqual([]);
  });
  it('a taken verdict picks; undoing it unpicks; other verdicts write nothing', () => {
    recordPick('p1', 'taken', NOW, file);
    recordPick('p2', 'liked', NOW, file);
    expect(pickedIds(readLedger(file))).toEqual(new Set(['p1']));
    recordPick('p1', 'undo-taken', NOW, file);
    expect(pickedIds(readLedger(file))).toEqual(new Set());
    expect(readLedger(file).length).toBe(2);
  });
  it('the config version changes with any scoring number, not with a reason or the reports folder', () => {
    const c = loadIdeaConfig();
    const v = configVersion(c);
    expect(v).toMatch(/^[0-9a-f]{8}$/);
    expect(configVersion({ ...c, weights: { ...c.weights, demand: { ...c.weights.demand, weight: 19 } } })).not.toBe(v);
    expect(configVersion({ ...c, winnerX: { ...c.winnerX, value: 4 } })).not.toBe(v);
    expect(configVersion({ ...c, decay: { ...c.decay, points: [[1, 0.3], [28, 1]] } })).not.toBe(v);
    expect(configVersion({ ...c, minChecked: { ...c.minChecked, value: 30 } })).not.toBe(v);
    expect(configVersion({ ...c, genericWords: { ...c.genericWords, words: ['ai'] } })).not.toBe(v);
    expect(configVersion({ ...c, staleDays: { ...c.staleDays, value: 5 } })).not.toBe(v);
    expect(configVersion({ ...c, breakoutScale: { ...c.breakoutScale, value: 200 } })).not.toBe(v);
    expect(configVersion({ ...c, winnerX: { ...c.winnerX, reason: 'other words' } })).toBe(v);
    expect(configVersion({ ...c, reportsDir: '/elsewhere' })).toBe(v);
  });
  it('the sweep filters do not change the config version: they pick breakouts, not scores', () => {
    const c = loadIdeaConfig();
    expect(configVersion({ ...c, sweep: { ...c.sweep, minScore: 9 } })).toBe(configVersion(c));
  });
  it('the stranger list does not change the config version', () => {
    const c = loadIdeaConfig();
    expect(configVersion({ ...c, stranger: { ...c.stranger, jargon: ['x'] } })).toBe(configVersion(c));
  });
});
