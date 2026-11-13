// Shared pieces for the generic scenes: a design frame that scales to the format, entrances, a heading,
// a counting number and a hand-drawn loop. Colours and faces come from the theme. Scenes that lay text out
// work in a 1920 x 1080 design box (`Frame`) that is scaled to the frame, so one layout fits any format.
import React from 'react';
import { AbsoluteFill, interpolate, useVideoConfig } from 'remotion';

import { backdropCss, backdropOf, edgeCss, gridStyle } from '../lib/backdrop.mjs';
import { easeOut, reveal } from './common';
import { loopPath } from '../lib/loop.mjs';
import { Theme } from './theme';

export const DESIGN = { w: 1920, h: 1080 };

/** How much the design box is scaled to fit the frame (1 at 1920 x 1080). */
export const useScale = () => {
  const { width, height } = useVideoConfig();
  return Math.min(width / DESIGN.w, height / DESIGN.h);
};

/** The one backdrop of every shot (look.motion.backdrop): a quiet vignette over the whole frame, a flat edge colour under it. */
export const Backdrop: React.FC<{ theme: Pick<Theme, 'backdrop'> }> = ({ theme }) => {
  const b = backdropOf(theme.backdrop);
  const grid = gridStyle(b);
  return (
    <>
      <AbsoluteFill style={{ backgroundColor: edgeCss(b), background: backdropCss(b) }} />
      {grid ? <AbsoluteFill style={grid} /> : null}
    </>
  );
};

/** The backdrop and the design box: children are placed in 1920 x 1080 units, centred in whatever the frame is. `bare` leaves the backdrop out (a layer over a scene that has its own). */
export const Frame: React.FC<{ theme: Theme; bare?: boolean; children: React.ReactNode }> = ({ theme, bare, children }) => {
  const { width, height } = useVideoConfig();
  const s = useScale();
  return (
    <AbsoluteFill style={{ fontFamily: theme.font, overflow: 'hidden' }}>
      {bare ? null : <Backdrop theme={theme} />}
      <div style={{ position: 'absolute', left: (width - DESIGN.w * s) / 2, top: (height - DESIGN.h * s) / 2, width: DESIGN.w, height: DESIGN.h, transform: `scale(${s})`, transformOrigin: '0 0' }}>{children}</div>
    </AbsoluteFill>
  );
};

/** A number counting from `from` to `to` between at and at + dur, with thousands separators. */
export const count = (t: number, at: number, dur: number, from: number, to: number) =>
  Math.round(interpolate(t, [at, at + dur], [from, to], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: easeOut })).toLocaleString('en-US');

/**
 * A hand-drawn loop around a box (frame pixels) that draws itself between at and at + dur: a squarish ellipse a
 * little outside the box, drawn twice with a small wobble, so it hugs a line without crossing its neighbours.
 */
export const Loop: React.FC<{ t: number; at: number; dur?: number; x: number; y: number; w: number; h: number; color: string; pad?: number }> = ({ t, at, dur = 0.6, x, y, w, h, color, pad }) => {
  const { width, height } = useVideoConfig();
  const u = height / 1080;
  const p = pad ?? 12 * u;
  const p1 = loopPath(x, y, w, h, p, 0.012, -2.2);
  const p2 = loopPath(x, y, w, h, p + 4 * u, 0.018, -2.0);
  const k1 = reveal(t, at, dur);
  const k2 = reveal(t, at + dur * 0.5, dur * 0.8);
  // nothing of a stroke shows before it starts: a round cap on a zero-length dash is a dot
  return (
    <svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
      {k1 > 0 ? <path d={p1.d} stroke={color} strokeWidth={5 * u} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${p1.len} ${p1.len}`} strokeDashoffset={p1.len * (1 - k1)} /> : null}
      {k2 > 0 ? <path d={p2.d} stroke={color} strokeWidth={3 * u} fill="none" strokeLinecap="round" opacity={0.6} strokeDasharray={`${p2.len} ${p2.len}`} strokeDashoffset={p2.len * (1 - k2)} /> : null}
    </svg>
  );
};

/** A line along an SVG path (frame pixels, `len` its length) that draws itself between at and at + dur. */
export const Draw: React.FC<{ t: number; at: number; dur?: number; d: string; len: number; color: string; width?: number; dash?: string; opacity?: number }> = ({ t, at, dur = 0.5, d, len, color, width = 4, dash, opacity = 1 }) => {
  const { width: W, height: H } = useVideoConfig();
  const k = reveal(t, at, dur);
  if (k <= 0) return null;
  return (
    <svg width={W} height={H} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', opacity }}>
      <path d={d} stroke={color} strokeWidth={width} fill="none" strokeDasharray={dash ?? `${len} ${len}`} strokeDashoffset={dash ? 0 : len * (1 - k)} strokeLinecap="round" />
    </svg>
  );
};
