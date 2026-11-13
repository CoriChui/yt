// A footage clip with its focus move: the recording fit into the frame, an optional push-in on one
// line, an optional spotlight on it, and covered or blurred spots (title bars, paths, a banner).
// Rects are frame pixels before the push-in; `yt cut focus` works them out from OCR boxes. No on-screen
// labels: facts the viewer needs go in the voice or a graphic's heading (AGENTS.md).
import React from 'react';
import { AbsoluteFill, Easing, Img, OffthreadVideo, interpolate, spring, staticFile, useVideoConfig } from 'remotion';

import { backdropOf, shotRadius, shotShadow } from '../lib/backdrop.mjs';
import { easeOut, reveal, useT } from './common';
import { Backdrop } from './parts';
import { fadeOut, riseIn, slideGone, SLIDE_SEC } from '../lib/popMotion.mjs';
import { Theme, useTheme } from './theme';

type Rect = { x: number; y: number; w: number; h: number };
type Cam = { s: number; tx: number; ty: number };
/** what's on screen at time t: the target line, the camera on it, and the spots to blur or cover */
/** seen: the target is really on screen in this sample (otherwise it's where it will be) */
/** spots: one box per target when a shot has several (target is then the box around them, for the camera) */
/** frame: the pane (or floating pane) the target sits in; everything outside it is dimmed (frameDim: how dark, 0.7 or 0.9 for a small pane) */
/** switchAt: when the content scrolled before this sample (the highlight and camera jump there, with the text) */
export type FocusSample = { t: number; switchAt?: number; target: Rect | null; spots?: Rect[]; frame?: Rect; frameDim?: number; seen?: boolean; cam: Cam | null; blur: Rect[]; hide: (Rect & { color?: string })[] };
export type FocusProps = {
  video: string;
  /** playback speed (0.5 = half speed) */
  rate?: number;
  fit: Rect;
  samples: FocusSample[];
  camAt?: number;
  camDur?: number;
  /** the camera the shot before ended on (same recording): the shot opens already framed and glides from it */
  camFrom?: Cam;
  /** spotlight color on the target, or none */
  spot?: 'match' | 'fail' | 'ink';
  spotAt?: number;
  /** the highlight's style: fail (red glow underline), point (amber marker sweep), pass (green wipe),
   *  quote (speaker tag and underline) or number; none of them dims the rest of the picture; it draws from kindAt, when its words are spoken */
  kind?: 'fail' | 'point' | 'pass' | 'quote' | 'number';
  /** a band of the output's top covered in the pane's own colour: a half line the picture's top edge cuts (frame px) */
  topBand?: { h: number; color: string };
  /** the top and bottom of the picture fade into this colour over h px (about a row and a half): half lines fade out instead of being cut */
  fade?: { h: number; color: string };
  kindAt?: number;
  speaker?: { name: string; clock: string; color: string };
  /** a slow push-in over the whole shot: the picture is this much bigger at the end (0.05 = 5%) */
  drift?: number;
  /** a picture card that springs in over the footage, holds, and slides out (a meme pop-in) */
  pop?: PopProps;
  /** drop the clip's own sound */
  mute?: boolean;
  /** a window on the stage: the footage sits on the one backdrop at the shot height (set by the planner) with soft corners and a soft shadow */
  stage?: boolean;
  /** screen or pixel-art footage: scale the picture nearest-neighbour so its pixels stay sharp */
  sharp?: boolean;
  theme?: Partial<Theme>;
  seconds: number;
};
export type PopProps = {
  /** the card's picture (a png with its own border, linked in by the renderer) */
  image: string;
  /** when it pops in and how long it stays before it slides out, in seconds */
  at: number;
  hold: number;
  /** its centre as a fraction of the frame, its height as a fraction of the frame height, its tilt in degrees */
  x: number;
  y: number;
  h: number;
  tilt: number;
  /** how it comes in: the default pop (a springy scale from nothing), or 'rise': a soft fade and a short rise (popMotion.mjs) */
  enter?: 'pop' | 'rise';
  /** how it leaves: the default pop-off (a spin and a fast slide), 'slide-right': a plain slide off the right edge with an ease-in,
   * or 'fade': a plain fade (popMotion.mjs) */
  exit?: 'slide-right' | 'fade';
};

export const Pop: React.FC<{ pop: PopProps; t: number }> = ({ pop, t }) => {
  const { fps, width, height } = useVideoConfig();
  if (t < pop.at) return null;
  const rise = pop.enter === 'rise';
  const fade = pop.exit === 'fade';
  const slide = pop.exit === 'slide-right';
  const inK = rise ? 1 : spring({ frame: (t - pop.at) * fps, fps, config: { damping: 9, stiffness: 190, mass: 0.7 } });
  const enter = rise ? riseIn(pop, t) : { opacity: 1, dy: 0 };
  const outStart = pop.at + pop.hold;
  const outK = fade ? 0 : interpolate(t, [outStart, outStart + (slide ? SLIDE_SEC : 0.3)], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.in(Easing.cubic) });
  const opacity = enter.opacity * (fade ? fadeOut(pop, t) : 1);
  if (outK >= 1 || opacity <= 0) return null;
  const dir = slide ? 1 : pop.x >= 0.5 ? 1 : -1;
  const gone = slide ? slideGone(pop, width, height) : 1500; // far enough that the whole card has left the frame
  return (
    <Img
      src={staticFile(pop.image)}
      style={{
        position: 'absolute',
        left: pop.x * width,
        top: pop.y * height,
        height: pop.h * height,
        opacity,
        transform: `translate(-50%, -50%) translateY(${enter.dy * height}px) translateX(${dir * outK * gone}px) rotate(${slide || fade ? pop.tilt : pop.tilt + dir * outK * 6}deg) scale(${Math.max(0, inK)})`,
        filter: 'drop-shadow(0 34px 44px rgba(0,0,0,0.7)) drop-shadow(0 6px 10px rgba(0,0,0,0.5))',
      }}
    />
  );
};

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** an SVG subpath for a rounded rectangle */
const roundRect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y} H${x + w - r} A${r} ${r} 0 0 1 ${x + w} ${y + r} V${y + h - r} A${r} ${r} 0 0 1 ${x + w - r} ${y + h} H${x + r} A${r} ${r} 0 0 1 ${x} ${y + h - r} V${y + r} A${r} ${r} 0 0 1 ${x + r} ${y} Z`;
const mixRect = (a: Rect, b: Rect, k: number): Rect => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), w: mix(a.w, b.w, k), h: mix(a.h, b.h, k) });

export const Focus: React.FC<FocusProps> = ({ video, rate = 1, fit, samples, camAt = 0.3, camDur = 0.7, camFrom, spot, spotAt, kind, kindAt, speaker, topBand, fade, drift = 0, pop, mute = false, stage = false, sharp = false, theme, seconds }) => {
  const t = useT();
  const { width: W, height: H } = useVideoConfig();
  const th = useTheme(theme);
  const bd = backdropOf(th.backdrop);
  const dz = 1 + drift * Math.min(1, t / Math.max(0.1, seconds));
  // the sample in force and the next one; moves happen in the last 0.2 s before the next sample
  let k = 0;
  while (k + 1 < samples.length && samples[k + 1].t <= t) k++;
  const cur = samples[k];
  const next = samples[k + 1] ?? cur;
  const m = next === cur ? 0 : next.switchAt !== undefined ? (t >= next.switchAt ? 1 : 0) : interpolate(t, [next.t - 0.2, next.t], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: easeOut });
  const target = cur?.target && next?.target ? mixRect(cur.target, next.target, m) : (cur?.target ?? null);
  const camNow = cur?.cam && next?.cam ? { s: mix(cur.cam.s, next.cam.s, m), tx: mix(cur.cam.tx, next.cam.tx, m), ty: mix(cur.cam.ty, next.cam.ty, m) } : (cur?.cam ?? null);
  // a shot opens already framed: with camFrom (it follows footage from the same recording) it glides from that
  // camera, without it the camera is at its framing from the first frame (no wide flash before the push-in)
  const intro = camNow ? (camFrom ? interpolate(t, [camAt, camAt + camDur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: easeOut }) : 1) : 0;
  const from = camFrom ?? { s: 1, tx: 0, ty: 0 };
  const s = camNow ? mix(from.s, camNow.s, intro) : 1;
  const tx = camNow ? mix(from.tx, camNow.tx, intro) : 0;
  const ty = camNow ? mix(from.ty, camNow.ty, intro) : 0;
  // the spotlight shows only while the line is really on screen (it fades between samples)
  const seenNow = (cur?.seen ? 1 - m : 0) + (next?.seen ? m : 0);
  // two samples with a different number of boxes never morph into each other: the boxes fade out and the
  // next set fades in (m passes the middle)
  const sameCount = !cur?.spots || !next?.spots || cur.spots.length === next.spots.length;
  const dip = sameCount ? 1 : Math.abs(1 - 2 * m);
  // a shot that follows another dimmed one (spotAt before 0) keeps the dim from its first frame, even while its target has not appeared yet
  const litStart = !!(spot && target && camFrom && spotAt !== undefined && spotAt < 0);
  const sp = spot && target ? reveal(t, spotAt ?? (camNow ? camAt + camDur * 0.6 : 0.3), 0.4) * seenNow * dip : 0;
  // the kind's own drawing runs from kindAt (when its words start); without it, from when the spotlight appears
  const kStart = kindAt ?? (spotAt !== undefined && spotAt > 0 ? spotAt : camNow ? camAt + camDur * 0.6 : 0.3);
  const draw = reveal(t, kStart, 0.55) * seenNow * dip;
  const KIND = th.highlight;
  // a kind that keeps the rest of the picture bright (the marker) does not dim it
  // no kind dims the rest of the picture any more: a highlight is an underline and nothing else
  const dimmed = false;
  // blur and cover what either neighboring sample shows, so nothing slips out while text scrolls
  const blur = [...(cur?.blur ?? []), ...(next !== cur ? next.blur : [])];
  const hide = [...(cur?.hide ?? []), ...(next !== cur ? next.hide : [])];
  // the boxes to light: one per target, moving with the text like the target does
  const spots: Rect[] = !target
    ? []
    : cur?.spots && next?.spots && cur.spots.length === next.spots.length
      ? cur.spots.map((r, i) => mixRect(r, next.spots![i], m))
      : m > 0.5 && next?.spots
        ? next.spots
        : (cur?.spots ?? [target]);
  // padding around each box: the boxes are snapped to the glyphs, and the gap to the next word is
  // about two thirds of a glyph's height, to the next line about half, so the pads stay inside those
  const pads = (r: Rect) => ({ x: Math.min(18, r.h * 0.3), y: Math.min(18, r.h * 0.18) });
  const lit = (r: Rect) => {
    const p = pads(r);
    return { x: r.x - p.x, y: r.y - p.y, w: r.w + 2 * p.x, h: r.h + 2 * p.y };
  };
  const spotColor = th.colors[spot ?? 'ink'];
  // the target's pane stays bright, the rest (the other pane, a floating pane in front) falls back;
  // with a spotlight the whole picture is dimmed anyway
  const frame = cur?.frame && next?.frame ? mixRect(cur.frame, next.frame, m) : (cur?.frame ?? null);
  // a small pane gets a harder dim, and then it stays even under a spotlight (the pane on a dark field)
  const dim = cur?.frameDim && next?.frameDim ? mix(cur.frameDim, next.frameDim, m) : (cur?.frameDim ?? 0.7);
  const strong = dim > 0.8;
  // a shot that opens already framed has the dim from its first frame
  // everything outside the pane the line sits in is covered, so no sliver of a neighbouring pane shows
  const fr = frame ? (camNow || camFrom ? 1 : reveal(t, 0.2, 0.5)) : 0;

  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      {/* the one backdrop of every shot; a footage window (stage) sits on it at the shot height with soft corners and a soft shadow */}
      <Backdrop theme={th} />
      <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transformOrigin: '50% 50%', transform: drift ? `scale(${dz})` : undefined }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transformOrigin: '0 0', transform: `translate(${tx}px, ${ty}px) scale(${s})` }}>
        <OffthreadVideo src={staticFile(video)} muted={mute} playbackRate={rate} style={{ position: 'absolute', left: fit.x, top: fit.y, width: fit.w, height: fit.h, ...(stage ? { borderRadius: shotRadius(bd, H / 1080), boxShadow: shotShadow(bd, H / 1080) } : {}), ...(sharp ? { imageRendering: 'pixelated' as const } : {}) }} />
        {blur.map((r, i) => (
          <div key={`b${i}`} style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, backdropFilter: 'blur(28px)', background: 'rgba(30,30,46,0.35)' }} />
        ))}
        {hide.map((r, i) => (
          <div key={`h${i}`} style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, background: r.color ?? th.colors.bg }} />
        ))}
        {frame && fr > 0 ? (
          <svg width={W} height={H} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
            <path fillRule="evenodd" fill={`rgba(10,12,20,${fr})`} d={`M-8000 -8000 H12000 V12000 H-8000 Z ${roundRect(frame.x, frame.y, frame.w, frame.h, 6 / s)}`} />
          </svg>
        ) : null}
        {spot && target ? (
          <>
            {/* everything but the target dims; the cut-out follows the rounded corners */}
            {/* a huge box-shadow with rounded corners gets dropped by Chrome, so the dim is a path:
                the whole layer minus the rounded target (even-odd fill) */}
            <svg width={W} height={H} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
              <path
                fillRule="evenodd"
                fill={`rgba(10,12,20,${(dimmed ? 0.74 : 0) * (litStart ? 1 : sp)})`}
                d={`M-8000 -8000 H12000 V12000 H-8000 Z ${(litStart && seenNow < 0.5 ? [] : spots).map((r) => { const b = lit(r); return roundRect(b.x, b.y, b.w, b.h, 12 / s); }).join(' ')}`}
              />
            </svg>
            {spots.map((r, i) => {
              const b = lit(r);
              if (kind) {
                // an underline that draws in as the phrase is spoken: red for a fail, green for a pass, amber for the rest
                const col = KIND[kind];
                return <div key={i} style={{ position: 'absolute', left: b.x, top: b.y + b.h - 2 / s, width: b.w, height: 7 / s, borderRadius: 4 / s, background: col, transformOrigin: 'left center', transform: `scaleX(${draw})` }} />;
              }
              return (
                <div
                  key={i}
                  style={{
                    position: 'absolute',
                    left: b.x,
                    top: b.y,
                    width: b.w,
                    height: b.h,
                    border: `${5 / s}px solid ${spotColor}`,
                    borderRadius: 12 / s,
                    boxShadow: `0 0 ${60 / s}px ${spotColor}88`,
                    boxSizing: 'border-box',
                    opacity: sp,
                  }}
                />
              );
            })}
          </>
        ) : null}
      </div>
      </div>
      {fade ? (
        <>
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: fade.h, background: `linear-gradient(${fade.color}, ${fade.color}00)` }} />
          <div style={{ position: 'absolute', left: 0, bottom: 0, width: W, height: fade.h, background: `linear-gradient(to top, ${fade.color}, ${fade.color}00)` }} />
        </>
      ) : null}
      {topBand ? <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: topBand.h, background: topBand.color }} /> : null}
      {pop ? <Pop pop={pop} t={t} /> : null}
    </AbsoluteFill>
  );
};
