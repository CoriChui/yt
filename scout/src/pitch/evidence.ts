import type { RisingSignal } from '../hooks/rising.js';
import type { Outlier } from '../yt/watchlist.js';
import type { Evidence } from './types.js';

/** Evidence from a breakout video the scout has seen. */
export function videoEvidence(o: Outlier): Evidence {
  return {
    kind: 'video',
    ref: o.videoId,
    url: `https://www.youtube.com/watch?v=${o.videoId}`,
    label: `${o.channelTitle}: ${o.title} (${o.views.toLocaleString('en-US')} views, ${o.subs.toLocaleString('en-US')} subs${o.isShort ? ', Short' : ''})`,
    ratio: Math.round(o.ratio * 10) / 10,
  };
}

/** Evidence from a rising community, release or game-chart signal. */
export function signalEvidence(s: RisingSignal): Evidence {
  return {
    kind: 'signal',
    ref: s.id,
    url: s.url,
    label: `${s.source}: ${s.title}`,
    ...(s.multiple !== null ? { multiple: Math.round(s.multiple * 10) / 10 } : {}),
    ...(s.tier ? { tier: s.tier } : {}),
  };
}
