import { describe, it, expect } from 'vitest';
import { rankOf, passesBar } from '../../src/pitch/rank.js';
import type { Pitch } from '../../src/pitch/types.js';

const pitch = (over: Partial<Pitch> = {}): Pitch => ({
  id: 'p1', createdAt: '2026-11-04T12:00:00Z', title: 'AI builds a forge game', build: 'b', whyNow: 'w',
  axes: ['entertaining'], evidence: [{ kind: 'video', ref: 'v', url: 'u', label: 'l', ratio: 6 }],
  effortDays: 5, trendLifeDays: 7, strength: 6, status: 'graded', risingAgain: false, ...over,
});

describe('rank and bar', () => {
  it('rank is the sum of the three axes', () => {
    expect(rankOf({ entertaining: 4, useful: 2, trendy: 5 })).toBe(11);
  });
  it('rank 9 with no axis at 4 does not pass', () => {
    expect(passesBar(pitch({ rank: 9, scores: { entertaining: 3, useful: 3, trendy: 3 } }), 9)).toBe(false);
    expect(passesBar(pitch({ rank: 9, scores: { entertaining: 4, useful: 3, trendy: 2 } }), 9)).toBe(true);
  });
  it('an unscored pitch never passes', () => {
    expect(passesBar(pitch(), 0)).toBe(false);
  });
});
