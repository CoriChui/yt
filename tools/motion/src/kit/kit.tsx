// The shared motion kit. Scenes are assembled from these pieces, not invented one by one.
// Everything is a pure function of `t` (seconds since the shot started) or of useCurrentFrame(): no wall clock, no random,
// so a render is deterministic. Sizes are in the 1920 x 1080 design box that Frame scales to the real frame.
// Numbers live in tokens.mjs (see skills/motion-craft/numbers.md). Colours come from the theme, never from literals here.
import React, { createContext, useContext, useId } from 'react';
import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion';

import { Backdrop, DESIGN, useScale } from '../parts';
import { Theme } from '../theme';
import { alpha, shade } from '../../lib/kit/colors.mjs';
import { EASE, clamp01, lerp, mv, ramp } from '../../lib/kit/ease.mjs';
import { TOKENS, driftRate, mergeTokens } from '../../lib/kit/tokens.mjs';
import { bump, chain, creep, crowd, dimLevel, driftScale, grainStep, holdFor, markK, onVoice, speedOf, startsFor } from '../../lib/kit/timing.mjs';

export { EASE, TOKENS, bump, chain, clamp01, creep, crowd, dimLevel, driftRate, holdFor, lerp, markK, mergeTokens, mv, onVoice, ramp, startsFor };
export { durFor } from '../../lib/kit/tokens.mjs';

export type Tokens = typeof TOKENS;
export type Rect = { x: number; y: number; w: number; h: number };
export type Pt = [number, number];
export type EaseName = keyof typeof EASE;
export type Kind = 'tile' | 'label' | 'card' | 'big' | 'strip' | 'layout';

/** The token table in use. A channel's overrides (config motion.tokens) come in as the `tokens` prop of a scene and go in `Stage`. */
const TokenContext = createContext<Tokens>(TOKENS);
export const useTokens = () => useContext(TokenContext);

/** how far an object's move has got (0 to 1), lagging the move by 4 frames: surfaces read it to grow their shadow */
export const LiftContext = createContext(1);

/** spring progress from time `at`: only small tiles bounce (6 to 7 percent), calm lands flat */
export const spr = (t: number, at: number, fps: number, cfg = TOKENS.spring.tile) => (t <= at ? 0 : spring({ frame: (t - at) * fps, fps, config: cfg }));

// ---- motion blur (directional) ----
const BlurDef: React.FC<{ id: string; bx: number; by: number }> = ({ id, bx, by }) => (
  <svg width={0} height={0} style={{ position: 'absolute', left: 0, top: 0 }}>
    <defs>
      <filter id={id} x="-40%" y="-40%" width="180%" height="180%" colorInterpolationFilters="sRGB">
        <feGaussianBlur stdDeviation={`${bx.toFixed(2)} ${by.toFixed(2)}`} />
      </filter>
    </defs>
  </svg>
);

/** x and y blur from the speed of a move: pass the position function, get the blur at time t (capped by tokens.motionBlur) */
export const speedBlur = (pos: (t: number) => Pt, t: number, fps: number, tok: Tokens = TOKENS): Pt => {
  const [sx, sy] = speedOf(pos, t, fps);
  return [Math.min(tok.motionBlur.max, sx * tok.motionBlur.k), Math.min(tok.motionBlur.max, sy * tok.motionBlur.k)];
};

/** a div blurred by (bx, by) px along each axis plus `soft` px all round; nothing at all when all are tiny. Use it only while a thing moves fast. */
export const MotionBlur: React.FC<{ bx: number; by: number; soft?: number; style?: React.CSSProperties; children?: React.ReactNode }> = ({ bx, by, soft = 0, style, children }) => {
  const id = 'mb' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const on = bx + by + soft > 0.3;
  return (
    <div style={{ ...style, filter: on ? `url(#${id})` : undefined }}>
      {on ? <BlurDef id={id} bx={bx + soft} by={by + soft} /> : null}
      {children}
    </div>
  );
};

// ---- surfaces and light ----
const LEVEL_SHADE = [0.05, 0.09, 0.13] as const;

/**
 * The one card look: a step lighter per level than the theme's panel, light from the top left (a soft corner gradient and a 1 px
 * inner highlight), a hairline edge, and three stacked shadows that grow with `lift` (a thing coming in from the camera).
 * `accent` tints a dashed or outlined card; `pulse` (0 to 1, see `bump`) flashes its edge once on arrival.
 */
export const Surface: React.FC<{
  theme: Theme;
  x: number;
  y: number;
  w: number;
  h: number;
  level?: 1 | 2 | 3;
  radius?: number;
  accent?: string;
  dashed?: boolean;
  pulse?: number;
  lift?: number;
  overflow?: 'hidden' | 'visible';
  style?: React.CSSProperties;
  children?: React.ReactNode;
}> = ({ theme, x, y, w, h, level = 2, radius = 20, accent, dashed, pulse = 0, lift, overflow = 'visible', style, children }) => {
  const ctx = useContext(LiftContext);
  const l = 0.45 + 0.55 * (lift ?? ctx);
  const a = shade(theme.colors.panel, LEVEL_SHADE[level - 1]);
  const b = theme.colors.panel;
  const edge = accent ? (dashed ? accent : alpha(accent, 0.8)) : 'rgba(255,255,255,0.075)';
  const shadows = [
    `0 1px 2px rgba(0,0,0,${0.25 * l})`,
    `0 ${8 * l}px ${24 * l}px rgba(0,0,0,${0.3 * l})`,
    `0 ${24 * l}px ${64 * l}px rgba(0,0,0,${0.35 * l})`,
    'inset 0 1px 0 rgba(255,255,255,0.09)',
  ];
  if (pulse > 0 && accent) shadows.push(`0 0 0 ${5 * pulse}px ${alpha(accent, 0.24 * (1 - pulse))}`);
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: w,
        height: h,
        borderRadius: radius,
        boxSizing: 'border-box',
        overflow,
        background: accent && dashed ? alpha(accent, 0.1) : `radial-gradient(90% 130% at 0% 0%, rgba(255,255,255,0.075), rgba(255,255,255,0) 58%), linear-gradient(180deg, ${a}, ${b})`,
        border: `${dashed ? 2.5 : 1.5}px ${dashed ? 'dashed' : 'solid'} ${edge}`,
        boxShadow: shadows.join(', '),
        ...style,
      }}
    >
      {children}
    </div>
  );
};

// ---- grain and the stage ----
const grainTile = (seed: number) =>
  `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' seed='${seed}' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='256' height='256' filter='url(#n)'/></svg>`)}")`;

/** a light, seeded grain over the whole frame (kills banding in a gradient backdrop); the tile steps every 2 frames. `opacity` 0 draws nothing. */
export const Grain: React.FC<{ opacity?: number; seed?: number }> = ({ opacity, seed = 3 }) => {
  const frame = useCurrentFrame();
  const tok = useTokens();
  const o = opacity ?? tok.grain;
  if (!(o > 0)) return null;
  const [gx, gy] = grainStep(frame);
  return <AbsoluteFill style={{ backgroundImage: grainTile(seed), backgroundSize: '256px 256px', backgroundPosition: `${gx}px ${gy}px`, mixBlendMode: 'overlay', opacity: o, pointerEvents: 'none' }} />;
};

/**
 * The stage of every kit scene: the backdrop over the whole frame, the 1920 x 1080 design box with an optional idle drift on the
 * content (the backdrop stays put), and the grain over everything. The drift is off by default and held to the config cap
 * (`tokens.drift`, motion.drift and motion.peakDrift): with the default config a scene stays still. `drift={0}` keeps a scene still.
 * The backdrop is the one every tool draws (look.motion.backdrop, backdrop.mjs).
 */
export const Stage: React.FC<{ theme: Theme; tokens?: Partial<Tokens>; drift?: number; peak?: boolean; grain?: boolean; children: React.ReactNode }> = ({ theme, tokens, drift, peak, grain = true, children }) => {
  const tok = mergeTokens(tokens) as Tokens;
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const s = useScale();
  const t = frame / fps;
  // the drift passes through scale 1 in the middle of the shot (a plain hold shrinks a little at the start and grows a little at the end), so
  // content laid out to fill 92 percent of the height never gets past its margin; a story peak pushes in from 1
  const { durationInFrames } = useVideoConfig();
  const rate = driftRate(tok, { rate: drift, peak });
  // the box is scaled about its own centre, so it is placed unscaled at the frame's centre (a frame bigger than 1920 x 1080 scales it by s)
  const k = s * (peak ? driftScale(t, rate) : 1 + rate * (t - durationInFrames / fps / 2));
  return (
    <TokenContext.Provider value={tok}>
      <AbsoluteFill style={{ fontFamily: theme.font, overflow: 'hidden' }}>
        <Backdrop theme={theme} />
        <div style={{ position: 'absolute', left: (width - DESIGN.w) / 2, top: (height - DESIGN.h) / 2, width: DESIGN.w, height: DESIGN.h, transform: `scale(${k})`, transformOrigin: '50% 50%' }}>{children}</div>
        {grain ? <Grain opacity={tok.grain} /> : null}
      </AbsoluteFill>
    </TokenContext.Provider>
  );
};

// ---- entrances ----
const KIND_EASE: Record<Kind, EaseName> = { tile: 'out', label: 'out', card: 'inOut', big: 'dolly', strip: 'slide', layout: 'fan' };
const KIND_DUR: Record<Kind, keyof Tokens['dur']> = { tile: 'tile', label: 'label', card: 'card', big: 'dolly', strip: 'strip', layout: 'layout' };

/**
 * An entrance by kind of move. Linear opacity (never a spring), the move on the kind's own curve and duration (or `dur`), a soft
 * blur that clears 15 percent slower than the opacity, and a directional blur while it moves fast. Small tiles use the stiff spring
 * (the only thing that overshoots). The shadow grows 4 frames behind the move (follow-through). `box` keeps the filter small.
 */
export const Enter: React.FC<{
  t: number;
  at: number;
  kind?: Kind;
  dx?: number;
  dy?: number;
  scale?: number;
  dur?: number;
  box?: Rect;
  origin?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}> = ({ t, at, kind = 'card', dx = 0, dy = 30, scale = 1, dur, box, origin = '50% 50%', style, children }) => {
  const tok = useTokens();
  const { fps } = useVideoConfig();
  const D = dur ?? tok.dur[KIND_DUR[kind]];
  const fadeSec = tok.fade[kind];
  const bouncy = kind === 'tile' && dur === undefined;
  const prog = (tt: number) => (bouncy ? clamp01(spr(tt, at, fps, tok.spring.tile)) : mv(tt, at, D, KIND_EASE[kind]));
  const raw = bouncy ? spr(t, at, fps, tok.spring.tile) : prog(t);
  const fade = ramp(t, at, at + fadeSec);
  const resolve = 1 - ramp(t, at, at + fadeSec * 1.15);
  const [bx, by] = speedBlur((tt) => [(1 - prog(tt)) * dx, (1 - prog(tt)) * dy], t, fps, tok);
  const lift = ramp(t, at + 4 / fps, at + D + 4 / fps);
  if (fade <= 0) return null;
  const wrap: React.CSSProperties = {
    position: 'absolute',
    ...(box ? { left: box.x, top: box.y, width: box.w, height: box.h } : { left: 0, top: 0, width: DESIGN.w, height: DESIGN.h }),
    ...style,
    transformOrigin: origin,
    opacity: fade * ((style?.opacity as number) ?? 1),
    transform: `translate(${(1 - raw) * dx}px, ${(1 - raw) * dy}px) scale(${1 + (scale - 1) * (1 - raw)})`,
  };
  return (
    <LiftContext.Provider value={lift}>
      <MotionBlur bx={bx} by={by} soft={resolve * tok.soft[kind]} style={wrap}>
        {box ? <div style={{ position: 'absolute', left: -box.x, top: -box.y, width: 0, height: 0 }}>{children}</div> : children}
      </MotionBlur>
    </LiftContext.Provider>
  );
};

// ---- text ----
/** the style of one piece of text that arrives at `s`: opacity 300 ms, blur 350 ms, tracking 250 ms, a short rise. The layout never shifts. */
export const revealStyle = (t: number, s: number, chars: number, tok: Tokens = TOKENS, o: { blur?: number; track?: number; rise?: number } = {}): React.CSSProperties => {
  const { blur = tok.text.blur, track = tok.text.trackEm, rise = tok.text.rise } = o;
  const fade = ramp(t, s, s + tok.text.opacitySec);
  const bl = (1 - ramp(t, s, s + tok.text.blurSec)) * blur;
  const tr = (1 - EASE.out(ramp(t, s, s + tok.text.trackSec))) * track;
  return {
    display: 'inline-block',
    opacity: fade,
    filter: bl > 0.3 ? `blur(${bl.toFixed(2)}px)` : undefined,
    letterSpacing: tr > 0 ? `${tr.toFixed(4)}em` : undefined,
    marginRight: tr > 0 ? `${(-tr * chars).toFixed(4)}em` : undefined,
    transform: `translateY(${(1 - EASE.out(ramp(t, s, s + 0.3))) * rise}px)`,
  };
};

/**
 * Words (or letters) that arrive one after another. `times` gives each word's start (from the voice, see `onVoice`); without it
 * `step` spaces them. `letters` splits a short label into letters one frame apart: use it on one or two words only
 * (letters on a sentence read as a template).
 */
export const Words: React.FC<{ t: number; at?: number; times?: number[]; step?: number; text: string; letters?: boolean; track?: number; blur?: number; rise?: number; style?: React.CSSProperties }> = ({ t, at = 0, times, step = 0.07, text, letters = false, track, blur, rise, style }) => {
  const tok = useTokens();
  const words = text.split(' ');
  return (
    <span style={style}>
      {words.map((w, i) => {
        const s = times?.[i] ?? at + i * step;
        if (letters) {
          return (
            <span key={i} style={{ display: 'inline-block', whiteSpace: 'pre' }}>
              {[...w].map((ch, j) => (
                <span key={j} style={revealStyle(t, s + j * tok.stagger.letter, 1, tok, { blur, track: 0, rise })}>
                  {ch}
                </span>
              ))}
              {i < words.length - 1 ? ' ' : ''}
            </span>
          );
        }
        return (
          <React.Fragment key={i}>
            <span style={revealStyle(t, s, [...w].length, tok, { blur, track, rise })}>{w}</span>
            {i < words.length - 1 ? ' ' : ''}
          </React.Fragment>
        );
      })}
    </span>
  );
};

// ---- lines, dots, marks ----
export type PathFn = (u: number) => Pt;
export const line = (a: Pt, b: Pt): PathFn => (u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
export const curve = (a: Pt, c: Pt, b: Pt): PathFn => (u) => {
  const m = 1 - u;
  return [m * m * a[0] + 2 * m * u * c[0] + u * u * b[0], m * m * a[1] + 2 * m * u * c[1] + u * u * b[1]];
};
const svgOf = (f: PathFn, upto = 1, steps = 40): string => {
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const [x, y] = f((i / steps) * upto);
    d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)} `;
  }
  return d;
};

/**
 * A connector that draws itself along `path` on the draw curve (near linear, a short brake), then carries travelling dots: `dots`
 * small dots ride it start to end every `period` seconds, evenly spaced, so a link reads as alive. An arrow head lands with the line.
 */
export const Wire: React.FC<{ t: number; at: number; dur?: number; path: PathFn; color: string; width?: number; dash?: string; head?: boolean; dots?: number; period?: number; dotColor?: string }> = ({ t, at, dur, path, color, width = 6, dash, head = true, dots = 0, period = 1.4, dotColor }) => {
  const tok = useTokens();
  const D = dur ?? tok.dur.draw;
  const k = mv(t, at, D, 'draw');
  if (k <= 0) return null;
  const [hx, hy] = path(k);
  const [px, py] = path(Math.max(0, k - 0.02));
  const ang = Math.atan2(hy - py, hx - px);
  const hl = 23;
  const wing = (a: number): Pt => [hx - Math.cos(ang + a) * hl, hy - Math.sin(ang + a) * hl];
  const a = wing(0.5);
  const b = wing(-0.5);
  const landed = k > 0.98;
  return (
    <svg width={DESIGN.w} height={DESIGN.h} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
      <path d={svgOf(path, k)} stroke={color} strokeWidth={width} fill="none" strokeLinecap="round" strokeDasharray={dash} />
      {head && landed ? <path d={`M${a[0]} ${a[1]} L${hx} ${hy} L${b[0]} ${b[1]}`} stroke={color} strokeWidth={width} fill="none" strokeLinecap="round" strokeLinejoin="round" /> : null}
      {landed
        ? Array.from({ length: dots }, (_, i) => {
            const u = (((t - at - D) / period + i / Math.max(1, dots)) % 1 + 1) % 1;
            const [x, y] = path(u);
            const fade = Math.sin(Math.PI * u);
            return <circle key={i} cx={x} cy={y} r={width * 0.95} fill={dotColor ?? color} opacity={0.35 + 0.65 * fade} />;
          })
        : null}
    </svg>
  );
};

/**
 * The marker for dim-and-mark: a sweep that grows from the left behind a run of text on the in-out curve and runs away to the
 * right when it ends. Pair it with `dimLevel` on the lines that are not marked. For designed text holds only: on footage a highlight stays an underline (docs/decisions/0003).
 */
export const Mark: React.FC<{ t: number; at: number; out?: number; dur?: number; x: number; y: number; w: number; h: number; color: string; radius?: number }> = ({ t, at, out, dur = 0.5, x, y, w, h, color, radius = 8 }) => {
  const kin = mv(t, at, dur, 'inOut');
  const kout = out === undefined ? 0 : mv(t, out, dur * 0.7, 'inOut');
  if (kin <= 0 || kout >= 1) return null;
  return <div style={{ position: 'absolute', left: x + w * kout, top: y, width: Math.max(0, w * (kin - kout)), height: h, borderRadius: radius, background: color }} />;
};
