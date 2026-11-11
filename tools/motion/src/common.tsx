// Shared pieces for every scene: time in seconds and ease-out reveals.
import { Easing, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';

export const easeOut = Easing.bezier(0.16, 1, 0.3, 1);

/** seconds since the shot started */
export const useT = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return frame / fps;
};

/** 0 -> 1 between at and at + dur, eased out */
export const reveal = (t: number, at: number, dur = 0.4) =>
  interpolate(t, [at, at + dur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: easeOut });

/** 1 -> 0 between at and at + dur (for exits) */
export const hide = (t: number, at: number, dur = 0.3) => 1 - reveal(t, at, dur);

/** characters typed by time t, starting at `at`, `cps` characters a second */
export const typed = (t: number, at: number, text: string, cps = 30) =>
  Math.max(0, Math.min(text.length, Math.floor((t - at) * cps)));
