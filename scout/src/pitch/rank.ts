import type { Axis, Pitch } from './types.js';

export function rankOf(s: Record<Axis, number>): number {
  return s.entertaining + s.useful + s.trendy;
}

/** Good enough for the digest: rank at or above the bar and at least one axis scored 4+. */
export function passesBar(p: Pitch, minRank: number): boolean {
  if (!p.scores || p.rank === undefined) return false;
  return p.rank >= minRank && Object.values(p.scores).some((v) => v >= 4);
}
