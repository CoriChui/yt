import { getDb } from '../db.js';
import { currentOutliers, type Outlier } from '../yt/watchlist.js';
import { risingSignals, type RisingSignal } from '../hooks/rising.js';
import { signalEvidence, videoEvidence } from '../pitch/evidence.js';
import type { Evidence } from '../pitch/types.js';
import { packagingOutlier } from './outliers.js';
import { chartVideo } from '../yt/charts.js';

/** Current outliers and rising signals, computed once and shared by every ref of one import. */
export interface EvidenceContext {
  outliers: Map<string, Outlier>;
  rising: Map<string, RisingSignal>;
}

export function evidenceContext(now: Date): EvidenceContext {
  return {
    outliers: new Map(currentOutliers(0, now).map((o) => [o.videoId, o])),
    rising: new Map(risingSignals(now, 200).map((s) => [s.id, s])),
  };
}

const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Evidence for a pack ref, built from stored data at any age: `v:<videoId>`, a signal id, `q:<suggestion>`
 * or `c:<commentId>`. Not `o:`, which only counts in packaging (`resolveOutlierRef`). Ratio, multiple and tier come only from what is current. Null when nothing matches.
 */
export function resolveRef(ref: string, now: Date, ctx: EvidenceContext = evidenceContext(now)): Evidence | null {
  const db = getDb();
  if (ref.startsWith('v:')) {
    const id = ref.slice(2);
    const o = ctx.outliers.get(id);
    if (o) return videoEvidence(o);
    const v = db
      .prepare(
        `SELECT v.title, COALESCE(c.title, '') ctitle,
                (SELECT views FROM snapshots s WHERE s.video_id = v.id ORDER BY at DESC LIMIT 1) views
         FROM videos v LEFT JOIN channels c ON c.id = v.channel_id WHERE v.id = ?`,
      )
      .get(id) as { title: string; ctitle: string; views: number | null } | undefined;
    if (!v) {
      // a video seen only on YouTube's charts (src/yt/charts.ts)
      const c = chartVideo(id);
      return c ? { kind: 'video', ref: id, url: watchUrl(id), label: `${c.channelTitle}: ${c.title} (${c.views.toLocaleString('en-US')} views, on the charts)`, ...(c.ratio !== null ? { ratio: Math.round(c.ratio * 10) / 10 } : {}) } : null;
    }
    const views = v.views === null ? '' : ` (${v.views.toLocaleString('en-US')} views)`;
    return { kind: 'video', ref: id, url: watchUrl(id), label: `${v.ctitle}: ${v.title}${views}` };
  }
  if (ref.startsWith('q:')) {
    const text = ref.slice(2);
    const row = db.prepare('SELECT suggestion FROM suggestions WHERE suggestion = ? LIMIT 1').get(text);
    if (!row) return null;
    return {
      kind: 'search', ref, label: `search: ${text}`,
      url: `https://www.youtube.com/results?search_query=${encodeURIComponent(text)}`,
    };
  }
  if (ref.startsWith('c:')) {
    const id = ref.slice(2);
    const c = db.prepare('SELECT video_id, text FROM comment_requests WHERE id = ?').get(id) as
      | { video_id: string; text: string }
      | undefined;
    if (!c) return null;
    return { kind: 'request', ref, url: `${watchUrl(c.video_id)}&lc=${id}`, label: `request: ${cut(c.text, 120)}` };
  }
  const r = ctx.rising.get(ref);
  if (r) return signalEvidence(r);
  const s = db.prepare('SELECT source, url, title FROM signals WHERE id = ?').get(ref) as
    | { source: string; url: string; title: string }
    | undefined;
  if (!s) return null;
  return { kind: 'signal', ref, url: s.url, label: `${s.source}: ${s.title}` };
}

/** The pack's breakout bar: a collected video counts as a packaging outlier at this multiple of its channel's usual. */
export const BREAKOUT_RATIO = 3;

/**
 * Evidence for a packaging outlier ref: `o:<id>` from an imported finder run, or `v:<id>` while that video is a
 * current breakout. Null when the ref is neither.
 */
export function resolveOutlierRef(ref: string, _now: Date, ctx: EvidenceContext): Evidence | null {
  if (ref.startsWith('o:')) {
    // Finder scores (often in the hundreds) are a different scale from breakout ratios, so `o:` never counts
    // as pitch evidence: it would swamp evidence strength, dedup and the weekly direction.
    const o = packagingOutlier(ref.slice(2));
    if (!o) return null;
    return {
      kind: 'outlier', ref: o.id, url: watchUrl(o.id), multiple: o.score,
      label: `${o.channel}: ${o.title} (${o.views.toLocaleString('en-US')} views, ${o.score.toFixed(1)}x usual)`,
    };
  }
  if (!ref.startsWith('v:')) return null;
  const o = ctx.outliers.get(ref.slice(2));
  if (o) return o.ratio >= BREAKOUT_RATIO ? videoEvidence(o) : null;
  const c = chartVideo(ref.slice(2));
  if (!c || c.ratio === null || c.ratio < BREAKOUT_RATIO) return null;
  return { kind: 'video', ref: c.videoId, url: watchUrl(c.videoId), label: `${c.channelTitle}: ${c.title} (${c.views.toLocaleString('en-US')} views, on the charts)`, ratio: Math.round(c.ratio * 10) / 10 };
}
