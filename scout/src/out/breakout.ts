import type { Pitch } from '../pitch/types.js';

const CAP_H = 72;

/** A breakout is trendy 5, short-lived (< 5 days) and strongly evidenced; at most one per 72h. */
export function shouldAlert(p: Pitch, lastAlertAt: string | null, now: Date): boolean {
  if (p.scores?.trendy !== 5) return false;
  if (!(p.trendLifeDays > 0 && p.trendLifeDays < 5)) return false;
  const strong = p.evidence.some((e) => (e.ratio ?? 0) >= 10 || e.tier === 'top');
  if (!strong) return false;
  if (lastAlertAt && now.getTime() - new Date(lastAlertAt).getTime() < CAP_H * 3600_000) return false;
  return true;
}
