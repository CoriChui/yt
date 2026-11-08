import { findPitchByPrefix, updatePitch } from '../pitch/store.js';
import type { Pitch } from '../pitch/types.js';

/** The 11-character video id from an id, a watch link, a youtu.be link or a Shorts link; null otherwise. */
export function videoIdOf(s: string): string | null {
  const t = s.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(t)) return t;
  const m = /(?:[?&]v=|youtu\.be\/|\/shorts\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/.exec(t);
  return m ? m[1] : null;
}

/** Links a pitch to the upload it became, so the pack can show planned packaging next to the shipped one. */
export function linkShipped(pitchPrefix: string, video: string): Pitch {
  const id = videoIdOf(video);
  if (!id) throw new Error(`${video} is not a YouTube video id or link`);
  const p = findPitchByPrefix(pitchPrefix);
  updatePitch(p.id, { videoId: id });
  return { ...p, videoId: id };
}
