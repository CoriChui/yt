export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** How many times the channel's typical views this video has. Null without a usable baseline. */
export function outlierRatio(views: number, baseline: number[]): number | null {
  if (baseline.length < 3) return null;
  const m = median(baseline);
  if (!m) return null;
  return views / m;
}

export function viewSpeed(prev: { at: string; views: number }, curr: { at: string; views: number }): number {
  const hours = (new Date(curr.at).getTime() - new Date(prev.at).getTime()) / 3600_000;
  if (hours <= 0) return 0;
  return (curr.views - prev.views) / hours;
}

export function isShort(durationS: number): boolean {
  return durationS <= 180;
}

export function parseIsoDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) return 0;
  const [, d, h, min, s] = m.map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

/** Views per day since upload, counting a video younger than a day as one day old. A missing or bad date gives the views as they are. */
export function viewsPerDay(views: number, publishedAt: string | null | undefined, now: Date): number {
  const t = publishedAt ? Date.parse(publishedAt) : NaN;
  if (!Number.isFinite(t)) return views;
  return views / Math.max(1, (now.getTime() - t) / 86400_000);
}
