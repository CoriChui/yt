import type { Evidence } from './types.js';

/** How strong the proof behind a pitch is: best outlier ratio or rising multiple; a top-lab release counts as 10. */
export function evidenceStrength(e: Evidence[]): number {
  let s = 1;
  for (const x of e) {
    if (x.ratio !== undefined) s = Math.max(s, x.ratio);
    if (x.multiple !== undefined) s = Math.max(s, x.multiple);
    if (x.tier === 'top') s = Math.max(s, 10);
  }
  return s;
}

/** A repeat within 30 days is dropped unless its evidence at least doubled. */
export function dedupDecision(match: { strength: number } | null, newStrength: number): 'new' | 'rising-again' | 'drop' {
  if (!match) return 'new';
  return newStrength >= 2 * match.strength ? 'rising-again' : 'drop';
}
