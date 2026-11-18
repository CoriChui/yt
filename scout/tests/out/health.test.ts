import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb } from '../helpers.js';
import { setState } from '../../src/db.js';
import { pacificDay } from '../../src/time.js';
import { recordRun, healthAlertText, healthLine } from '../../src/out/health.js';

const T0 = new Date('2026-11-04T12:00:00Z');
const pass = (h: number, results: Record<string, boolean>) => {
  const at = new Date(T0.getTime() + h * 3600_000);
  for (const [c, ok] of Object.entries(results)) recordRun(at, c, ok, ok ? undefined : 'boom');
  return at;
};
const FAIL = { watchlist: false, hn: true, reddit: true };
const OK = { watchlist: true, hn: true, reddit: false };

beforeEach(() => freshDb());

describe('healthAlertText', () => {
  it('alerts once after two failed passes, again only after a recovery', () => {
    pass(0, FAIL);
    expect(healthAlertText(pass(3, FAIL))).toMatch(/failed two passes/);
    expect(healthAlertText(pass(6, FAIL))).toBeNull();
    expect(healthAlertText(pass(9, OK))).toBeNull();
    pass(12, FAIL);
    expect(healthAlertText(pass(15, FAIL))).toMatch(/failed two passes/);
  });

  it('half the collectors failing counts as a failed pass', () => {
    pass(0, { watchlist: true, hn: false, reddit: false, github: true });
    expect(healthAlertText(pass(3, { watchlist: true, hn: false, reddit: false, github: true }))).toMatch(/failed/);
  });

  it('a quota-exhausted day sends only the quota alert, not a collection alert too', () => {
    setState('yt_quota_exhausted', pacificDay(T0));
    pass(0, FAIL);
    const first = healthAlertText(pass(1, FAIL));
    expect(first).toContain('product-ideas');
    expect(first).not.toMatch(/failed two passes/);
    expect(healthAlertText(pass(2, FAIL))).toBeNull();
  });

  it('quota exhaustion alerts once per Pacific day and names product-ideas', () => {
    setState('yt_quota_exhausted', pacificDay(T0));
    const first = healthAlertText(T0);
    expect(first).toContain('product-ideas');
    expect(healthAlertText(T0)).toBeNull();
  });
});

describe('healthLine', () => {
  it('summarises the last pass and quota', () => {
    const at = pass(0, OK);
    expect(healthLine(at)).toBe('collectors 2/3 ok · YouTube 0/10,000 units');
  });
});
