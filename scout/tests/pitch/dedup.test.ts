import { describe, it, expect } from 'vitest';
import { dedupDecision, evidenceStrength } from '../../src/pitch/dedup.js';
import type { Evidence } from '../../src/pitch/types.js';

const ev = (e: Partial<Evidence>): Evidence => ({ kind: 'video', ref: 'r', url: 'u', label: 'l', ...e });

describe('dedupDecision', () => {
  it('is new without a match', () => expect(dedupDecision(null, 3)).toBe('new'));
  it('is rising-again at 2x the old strength', () => expect(dedupDecision({ strength: 4 }, 8)).toBe('rising-again'));
  it('drops below 2x', () => expect(dedupDecision({ strength: 4 }, 7.9)).toBe('drop'));
});

describe('evidenceStrength', () => {
  it('takes the max of ratios, multiples and 10 for top-tier', () => {
    expect(evidenceStrength([ev({ ratio: 6 }), ev({ kind: 'signal', tier: 'top' })])).toBe(10);
    expect(evidenceStrength([ev({ ratio: 6 }), ev({ kind: 'signal', multiple: 7 })])).toBe(7);
  });
  it('is 1 with no evidence', () => expect(evidenceStrength([])).toBe(1));
});
