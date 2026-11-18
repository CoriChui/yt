// A measure reading: the scout's numbers for one upload (scout video-detail), with the retention curve put on
// the cut's timeline. The upload is the final cut, so a second into the video is the same second on the
// timeline; each point names the beat there (timelineStarts, the clock every other report uses). The reach
// report arrives about 2 days late, so impressions and click rate read before 3 days are marked partial.
import { readCut } from '../../roughcut/lib/cut.mjs';
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { findDips, findReplays } from './dips.mjs';
import { beatsNotInUpload, judgeTrim } from './trim.mjs';

export const PARTIAL_HOURS = 72;
export const LABELS = ['48h', '7d'];

/** The 11-character video id from an id, a watch link, a youtu.be link or a Shorts link; null otherwise. */
export function videoIdOf(s) {
  const t = String(s ?? '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(t)) return t;
  const m = /(?:[?&]v=|youtu\.be\/|\/shorts\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/.exec(t);
  return m ? m[1] : null;
}

/** The beat (1-based) playing at a timeline second; past the end, the last beat. */
export function beatAt(starts, sec) {
  const i = starts.findIndex((s) => sec >= s.start - 1e-6 && sec < s.end - 1e-6);
  return i < 0 ? starts.length : i + 1;
}

const r2 = (x) => Math.round(x * 100) / 100;

/** The curve on the timeline: [{ ratio, sec, at, watch (points, 100 = everyone), relative, beat }]. */
export function mapCurve(retention, durationSec, read) {
  const starts = timelineStarts(read);
  return [...retention]
    .sort((a, b) => a.ratio - b.ratio)
    .map((p) => {
      const sec = r2(p.ratio * durationSec);
      return { ratio: p.ratio, sec, at: fmtTimeline(sec), watch: r2(p.watchRatio * 100), relative: p.relative, beat: beatAt(starts, sec) };
    });
}

/**
 * Where the end drop starts: the last packaging.closeSec of the video or its last 5%, whichever is longer.
 * Everyone leaves at the end screen, so a fall there says nothing about a beat.
 */
export const endDropFrom = (durationSec, config) => durationSec - Math.max(Number(config?.packaging?.closeSec) || 0, 0.05 * durationSec);

/** The label a reading gets when none is given: 48h before 4 days, else 7d. */
export const labelFor = (ageHours) => (ageHours < 96 ? '48h' : '7d');

/** Hours after publishing that each reading is meant for, how far past it still counts as on time, and how early. */
export const WINDOW_HOURS = { '48h': 48, '7d': 168 };
export const LATE_AFTER_HOURS = 24;
export const EARLY_BY_HOURS = 12;

/**
 * 'on-time', 'late' or 'early': whether a reading taken at ageHours (counted from the publish time) is the
 * reading its label says. Only an on-time reading goes into the ranks and the packaging ledger as that label's value.
 * An unknown age is 'late': nothing vouches for it.
 */
export function timingOf(label, ageHours) {
  const target = WINDOW_HOURS[label];
  if (!Number.isFinite(ageHours) || target === undefined) return 'late';
  if (ageHours > target + LATE_AFTER_HOURS) return 'late';
  if (ageHours < target - EARLY_BY_HOURS) return 'early';
  return 'on-time';
}

/**
 * detail: scout video-detail output. Returns the reading kept in measure/<label>.json: the numbers, the curve
 * on the timeline, the dips and replays with their beat's label, shows and peak, the end drops (dips in the
 * closing run, kept apart: they never become findings), and warnings.
 */
export function buildReading(detail, { label, shippedAt, raw, config, live = null, liveError = null, analyticsThrough = null, trimmedEndAt = null }) {
  const read = readCut(raw, { config });
  const starts = timelineStarts(read);
  const cutSec = starts.at(-1)?.end ?? 0;
  const since = Date.parse(detail.publishedAt ?? '') || Date.parse(shippedAt ?? '');
  const ageHours = Number.isFinite(since) ? Math.round((Date.parse(detail.fetchedAt) - since) / 36e5) : null;
  const retention = mapCurve(detail.retention ?? [], detail.durationSec, read);
  const opts = { ...config.measure, durationSec: detail.durationSec };
  const named = (e) => ({ ...e, label: raw.beats[e.beat - 1]?.label ?? '', shows: raw.beats[e.beat - 1]?.shows ?? null, peak: raw.beats[e.beat - 1]?.peak ?? null });
  const partial = ageHours === null || ageHours < PARTIAL_HOURS;
  const endFrom = endDropFrom(detail.durationSec, config);
  const dips = findDips(retention, opts).map(named);
  const warnings = [];
  const judged = judgeTrim({ durationSec: detail.durationSec, cutSec, explicit: trimmedEndAt });
  let trim = null;
  if (judged.kind === 'trimmed') {
    const out = beatsNotInUpload(read, judged.trimmedEndAt).map((b) => ({ ...b, label: raw.beats[b.beat - 1]?.label ?? '' }));
    trim = { trimmedEndAt: judged.trimmedEndAt, source: judged.source, notInUpload: out };
    warnings.push(`the upload is ${fmtTimeline(detail.durationSec)}, the cut is ${fmtTimeline(cutSec)}: read as the cut with its end trimmed at ${fmtTimeline(judged.trimmedEndAt)} (${judged.source === 'auto' ? 'assumed from the upload length' : 'from shipped.json'}); beats before the trim are read, ${out.length ? `beat${out.length === 1 ? '' : 's'} ${out.map((b) => b.beat).join(', ')} ${out.length === 1 ? 'is' : 'are'} not in the upload` : 'every beat is in the upload'}`);
  } else if (judged.kind === 'mismatch') {
    warnings.push(`the upload is ${fmtTimeline(detail.durationSec)}, the cut is ${fmtTimeline(cutSec)}: beats are mapped by timeline time, so check the cut is the one uploaded; no findings are noted for yt measure propose (${judged.why})`);
  }
  if (detail.reach?.error) warnings.push(`the reach report could not be read: ${detail.reach.error}`);
  return {
    label,
    takenAt: detail.fetchedAt,
    videoId: detail.videoId,
    title: detail.title,
    publishedAt: detail.publishedAt,
    ageHours,
    timing: timingOf(label, ageHours),
    durationSec: detail.durationSec,
    cutSec: r2(cutSec),
    // set when the upload is the cut with its tail missing: where it stops, and the beats that are not in it
    trim,
    // the beats can be trusted to line up (same length, or a clean tail trim)
    beatsLineUp: judged.kind !== 'mismatch',
    // the public count from the Data API at takenAt; null when it could not be read (then the reading is not ranked)
    live: live ? { views: live.views, likes: live.likes ?? null, comments: live.comments ?? null, readAt: live.readAt } : null,
    ...(live ? {} : { liveError: liveError ?? 'the live public count was not read' }),
    views: live ? live.views : null,
    viewsSource: live ? 'live' : null,
    // what Analytics says: it covers fully processed days only, so it is behind the live count
    analytics: { views: detail.views, through: analyticsThrough },
    averageViewDuration: detail.averageViewDuration,
    averageViewPercentage: detail.averageViewPercentage,
    impressions: {
      value: detail.reach?.impressions ?? 0,
      ctr: detail.reach?.ctr ?? null,
      days: detail.reach?.days ?? 0,
      lastDay: detail.reach?.lastDay ?? null,
      partial,
      ...(partial ? { note: 'the reach report arrives about 2 days late; read impressions and click rate at 7 d' } : {}),
    },
    traffic: detail.traffic ?? [],
    retention,
    dips: dips.filter((d) => d.sec < endFrom - 1e-6),
    endDrops: dips.filter((d) => d.sec >= endFrom - 1e-6),
    replays: findReplays(retention, opts).map(named),
    warnings,
  };
}
