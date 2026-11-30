import type { IdeaConfig } from './config.js';
import type { NicheStats, NicheVideo } from './types.js';

const DAY = 86400_000;

/** The share of its day-28 views a video has at this age, from the config's decay curve. */
export function shareByAge(ageDays: number, points: [number, number][]): number {
  if (ageDays <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [a1, s1] = points[i];
    if (ageDays <= a1) {
      const [a0, s0] = points[i - 1];
      return s0 + ((ageDays - a0) / (a1 - a0)) * (s1 - s0);
    }
  }
  return points[points.length - 1][1];
}

export function day28(views: number, ageDays: number, cfg: IdeaConfig): number {
  return views / shareByAge(ageDays, cfg.decay.points);
}

/** Linear interpolation between ranks; null for no data. */
export function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = p * (s.length - 1);
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return s[lo] + (i - lo) * (s[hi] - s[lo]);
}

const median = (xs: number[]) => percentile(xs, 0.5);
const ageOf = (v: NicheVideo, now: Date) => (v.uploadDate ? (now.getTime() - Date.parse(`${v.uploadDate}T00:00:00Z`)) / DAY : null);

const isSmall = (v: NicheVideo, cfg: IdeaConfig) => v.subs !== null && v.subs >= cfg.smallChannel.min && v.subs <= cfg.smallChannel.max;

/** Small channels' wins, counted with the config's bar. The sweep's picked breakouts must already be left out. */
export function smallWins(videos: NicheVideo[], cfg: IdeaConfig): Pick<NicheStats, 'small' | 'smallWinners' | 'breakoutShare' | 'smallWin' | 'sleepyWins'> {
  const bar = cfg.smallWin;
  const small = videos.filter((v) => isSmall(v, cfg));
  const wins = small.filter((v) => (bar ? v.score >= bar.minX && v.views >= bar.minViews : v.score >= cfg.winnerX.value));
  return {
    small: small.length, smallWinners: wins.length, breakoutShare: small.length ? wins.length / small.length : null,
    ...(bar ? { smallWin: { minX: bar.minX, minViews: bar.minViews }, sleepyWins: wins.filter((v) => v.channelMedian < bar.sleepyMedian).length } : {}),
  };
}

export function nicheStats(videos: NicheVideo[], cfg: IdeaConfig, now: Date): NicheStats {
  const isWinner = (v: NicheVideo) => v.score >= cfg.winnerX.value;
  const small = videos.filter((v) => isSmall(v, cfg));
  const winners = videos.filter(isWinner);
  // past the curve's last point the curve says nothing, and old videos in search results are the ones that lasted
  const curveEnd = cfg.decay.points[cfg.decay.points.length - 1][0];
  const d28 = small.flatMap((v) => {
    const age = ageOf(v, now);
    return age === null || age > curveEnd ? [] : [day28(v.views, Math.max(age, 0), cfg)];
  });
  const p25 = percentile(d28, 0.25);
  const perDay = winners.flatMap((v) => {
    const age = ageOf(v, now);
    return age === null || age <= 0 ? [] : [v.views / age];
  });
  const per1k = (pick: (v: NicheVideo) => number | null) =>
    median(videos.flatMap((v) => (pick(v) === null || v.views <= 0 ? [] : [(pick(v)! / v.views) * 1000])));
  const lengths = videos.filter((v) => v.durationS > 0).map((v) => v.durationS / 60);
  return {
    n: videos.length,
    hiddenSubs: videos.filter((v) => v.subs === null).length,
    winners: winners.length,
    ...smallWins(videos, cfg),
    thin: small.length < cfg.thin.minSmall,
    day28: p25 === null ? null : { p25, p50: percentile(d28, 0.5)!, p75: percentile(d28, 0.75)! },
    viewsPerDay: median(perDay),
    likesPer1k: per1k((v) => v.likes),
    commentsPer1k: per1k((v) => v.comments),
    lengthMin: median(lengths),
  };
}
