import type { IdeaConfig } from './config.js';
import type { NicheStats, Outlook } from './types.js';

export const NEW_CHANNEL_NOTE = 'a new channel usually lands below this range';
export const SAMPLE_BIAS_NOTE = 'search results favour videos that did well, so this range may read high';
export const LOW_CONFIDENCE_NOTE = 'low confidence: a ranking of niches, not a promise';
/** Forecasts that must have been checked against real results before the low-confidence note goes. */
const CHECKED_FOR_CONFIDENCE = 3;

/**
 * Likely views after 28 days (the middle half of small-channel videos in the niche) and a rough subscriber
 * range from the config's general rule. `checked`: how many past forecasts were compared with real results.
 * `subject` is the idea's own words: a size note shows only when it names the note's word.
 */
export function growthOutlook(stats: NicheStats, cfg: IdeaConfig, checked: number, subject = ''): Outlook {
  // a range from a handful of videos would be false precision
  const d = stats.thin ? null : stats.day28;
  const views = d ? { low: Math.round(d.p25), high: Math.round(d.p75) } : null;
  const subs = views
    ? {
        low: Math.round((views.low * cfg.subsPer1k.low) / 1000),
        high: Math.round((views.high * cfg.subsPer1k.high) / 1000),
        rough: true as const,
        source: cfg.subsPer1k.source,
      }
    : null;
  const low = checked < CHECKED_FOR_CONFIDENCE;
  return {
    views,
    subs,
    confidence: {
      n: stats.small,
      widthX: views && views.low > 0 ? Math.round((views.high / views.low) * 10) / 10 : null,
      checked,
      low,
      notes: [
        ...(stats.thin ? [`too few small-channel videos for a range: ${stats.small}`] : []),
        ...(views ? [SAMPLE_BIAS_NOTE] : []),
        NEW_CHANNEL_NOTE,
        ...(cfg.sizeNotes ?? []).filter((n) => subject.toLowerCase().split(/[^a-z0-9]+/).includes(n.word.toLowerCase())).map((n) => n.note),
        ...(low ? [LOW_CONFIDENCE_NOTE] : []),
      ],
    },
  };
}
