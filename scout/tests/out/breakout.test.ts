import { describe, it, expect } from 'vitest';
import { shouldAlert } from '../../src/out/breakout.js';
import type { Pitch } from '../../src/pitch/types.js';

const NOW = new Date('2026-11-04T12:00:00Z');
const ago = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();
const p = (over: Partial<Pitch> = {}): Pitch => ({
  id: 'p', createdAt: NOW.toISOString(), title: 't', build: 'b', whyNow: 'w', axes: ['trendy'],
  evidence: [{ kind: 'video', ref: 'v', url: 'u', label: 'l', ratio: 12 }], effortDays: 3, trendLifeDays: 3,
  strength: 12, status: 'graded', risingAgain: false, scores: { entertaining: 4, useful: 2, trendy: 5 }, rank: 11, ...over,
});

describe('shouldAlert', () => {
  it('fires for trendy 5, short life, strong evidence, no prior alert', () => expect(shouldAlert(p(), null, NOW)).toBe(true));
  it('respects the 72h cap', () => {
    expect(shouldAlert(p(), ago(50), NOW)).toBe(false);
    expect(shouldAlert(p(), ago(73), NOW)).toBe(true);
  });
  it('needs trendy 5', () => expect(shouldAlert(p({ scores: { entertaining: 5, useful: 5, trendy: 4 } }), null, NOW)).toBe(false));
  it('needs a trend life under 5 days', () => expect(shouldAlert(p({ trendLifeDays: 6 }), null, NOW)).toBe(false));
  it('a top-lab release counts as strong evidence', () => {
    expect(shouldAlert(p({ evidence: [{ kind: 'signal', ref: 's', url: 'u', label: 'l', tier: 'top' }] }), null, NOW)).toBe(true);
  });
  it('a 6x outlier alone is not strong enough', () => {
    expect(shouldAlert(p({ evidence: [{ kind: 'video', ref: 'v', url: 'u', label: 'l', ratio: 6 }] }), null, NOW)).toBe(false);
  });
});
