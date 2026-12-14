// Outlier scoring: how far a video beats its own channel's usual views.

export function median(xs) {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Long-form only: Shorts and unknown lengths would drag the baseline. */
export const isLongForm = (e, minSec = 61) => Number.isFinite(e?.duration) && e.duration >= minSec && Number.isFinite(e?.view_count);

/**
 * A channel's baseline from its recent uploads (yt-dlp flat entries, newest first). skipNewest drops the
 * latest uploads, which haven't had time to collect views (frequent uploaders would look tiny otherwise).
 * exclude holds video ids left out before the median (a breakout should not pull up its own channel's usual views).
 * minSec is the shortest length counted (61 for long-form; 0 for a Shorts baseline, whose list holds only Shorts).
 * Returns null when there are too few videos to trust it.
 */
export function baseline(entries, { minVideos = 5, skipNewest = 0, exclude = new Set(), minSec = 61 } = {}) {
  const views = entries.slice(skipNewest).filter((e) => isLongForm(e, minSec) && !exclude.has(e.id)).map((e) => e.view_count);
  if (views.length < minVideos) return null;
  return { median: median(views), videos: views.length };
}

/**
 * Ranks search hits by views / their channel's median.
 * hits: [{id, title, channel, channel_id, view_count, duration, query}]
 * baselines: Map(channel_id -> {median, videos, followers?} | null); channels above maxFollowers are skipped
 */
export function rank(hits, baselines, { minViews = 20000, minDurationSec = 180, maxFollowers = Infinity, maxDurationSec = Infinity } = {}) {
  const seen = new Map();
  for (const h of hits) {
    if (!h?.id || seen.has(h.id)) {
      if (h?.id && seen.has(h.id)) seen.get(h.id).queries.add(h.query);
      continue;
    }
    seen.set(h.id, { ...h, queries: new Set([h.query]) });
  }
  const out = [];
  for (const h of seen.values()) {
    const b = baselines.get(h.channel_id);
    if (!b || !b.median) continue;
    if (b.followers && b.followers > maxFollowers) continue;
    // null >= 0 is true, so a hit with no view count would rank with a zero score when minViews is 0
    if (!Number.isFinite(h.view_count) || !(h.view_count >= minViews) || !(h.duration >= minDurationSec) || !(h.duration <= maxDurationSec)) continue;
    out.push({ ...h, queries: [...h.queries], channelMedian: b.median, score: h.view_count / b.median });
  }
  return out.sort((a, b) => b.score - a.score || b.view_count - a.view_count);
}

/** A channel's first n uploads (oldest first) from its newest-first listing, each scored against the channel median. */
export function earliest(entries, n = 20) {
  const b = baseline(entries, { minVideos: 1 });
  return entries
    .filter((e) => isLongForm(e))
    .slice()
    .reverse()
    .slice(0, n)
    .map((e, i) => ({ n: i + 1, id: e.id, title: e.title, view_count: e.view_count, duration: e.duration, score: b ? e.view_count / b.median : null }));
}
