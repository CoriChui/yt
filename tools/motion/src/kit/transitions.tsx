// Transitions: reusable pieces that hide a cut by explaining it. A hard cut is the default; any of these needs a cause
// (what became what) and counts against the video's budget (config motion.transitions.budget, default 3). A shot declares
// `transition: { type, cause }` in motion.json. They work on content layers only: the backdrop and the grain stay put.
//   Push    a velocity-matched slide with a soft crossfade at peak speed and directional motion blur
//   Iris    a short mask wipe seeded at the thing that caused it, ease-in, a lit edge ring
//   Carry   one object crosses the cut: a surface morphs from one rect to another while its content swaps
//   Camera  a big canvas with a camera that glides between stops (blur at peak speed), children may sit on parallax layers
// The maths is in transition-math.mjs (tested); these components only draw it.
import React, { createContext, useContext } from 'react';
import { useVideoConfig } from 'remotion';

import { DESIGN } from '../parts';
import { MotionBlur, Rect, speedBlur, useTokens } from './kit';
import { cameraAt, carryAt, irisAt, pushAt, type CamKey } from '../../lib/kit/transition-math.mjs';

export type { CamKey };
const W = DESIGN.w;
const H = DESIGN.h;
const fill = (extra: React.CSSProperties = {}): React.CSSProperties => ({ position: 'absolute', left: 0, top: 0, width: W, height: H, ...extra });

/**
 * Push: scene `from` leaves to the left while scene `to` arrives from the right (dir = -1; use 1 for back). Both move on the slide
 * curve, so the speed at the join matches; `from` fades over the first 70 percent and `to` in from 25 percent, so the overlap is
 * hidden at peak speed. `dist` is how far each travels (a third of the frame reads as a push, a whole frame as a flip).
 * Each scene should draw itself with its own local clock.
 */
export const Push: React.FC<{ t: number; at: number; dur?: number; dir?: 1 | -1; dist?: number; from: React.ReactNode; to: React.ReactNode }> = ({ t, at, dur, dir = -1, dist = 0.34 * W, from, to }) => {
  const tok = useTokens();
  const { fps } = useVideoConfig();
  const D = dur ?? tok.dur.push;
  const p = pushAt(t, at, D, { dir, dist });
  if (p.state === 'before') return <>{from}</>;
  if (p.state === 'after') return <>{to}</>;
  const [bx] = speedBlur((tt) => [pushAt(tt, at, D, { dir, dist }).k * dist, 0], t, fps, { ...tok, motionBlur: { ...tok.motionBlur, k: tok.motionBlur.k * 0.7 } });
  return (
    <>
      <MotionBlur bx={bx} by={0} style={fill({ opacity: p.fromOpacity, transform: `translateX(${p.fromX}px) scale(${p.fromScale})` })}>
        {from}
      </MotionBlur>
      <MotionBlur bx={bx} by={0} style={fill({ opacity: p.toOpacity, transform: `translateX(${p.toX}px) scale(${p.toScale})` })}>
        {to}
      </MotionBlur>
    </>
  );
};

/**
 * Iris: the layer `to` shows inside a disc that grows out of (cx, cy), the cause. Ease-in (t^2.2), no ease-out, 0.2 to 0.43 s,
 * seeded at 3 px, with a thin lit ring on the edge. The scene underneath softens and dims while it is covered.
 */
export const Iris: React.FC<{ t: number; at: number; dur?: number; cx: number; cy: number; ring?: string; from: React.ReactNode; to: React.ReactNode }> = ({ t, at, dur, cx, cy, ring = 'rgba(255,255,255,0.5)', from, to }) => {
  const tok = useTokens();
  const D = dur ?? tok.dur.wipe;
  const s = irisAt(t, at, D, cx, cy, W, H);
  if (s.state === 'before') return <>{from}</>;
  if (s.state === 'after') return <>{to}</>;
  return (
    <>
      <div style={fill({ opacity: 1 - 0.5 * s.k, filter: s.k > 0.05 ? `blur(${s.k * 5}px)` : undefined })}>{from}</div>
      <div style={fill({ clipPath: `circle(${s.r}px at ${cx}px ${cy}px)` })}>{to}</div>
      <div style={{ position: 'absolute', left: cx - s.r, top: cy - s.r, width: s.r * 2, height: s.r * 2, borderRadius: s.r, border: `2px solid ${ring}`, opacity: 1 - 0.7 * s.k, boxShadow: `0 0 20px ${ring}`, boxSizing: 'border-box' }} />
    </>
  );
};

/**
 * Carry: one object crosses the cut. The shell morphs from rect `a` to rect `b`; `A` (anchored at its top left) fades out over the
 * first 40 percent and `B` fades in from 50 percent, so the words swap while the shell moves and never show together. `shell` draws the surface (so the caller
 * picks its look) and gets the live rect.
 */
export const Carry: React.FC<{
  t: number;
  at: number;
  a: Rect;
  b: Rect;
  dur?: number;
  shell: (rect: Rect, children: React.ReactNode) => React.ReactNode;
  A: React.ReactNode;
  B: React.ReactNode;
}> = ({ t, at, a, b, dur, shell, A, B }) => {
  const tok = useTokens();
  const c = carryAt(t, at, a, b, dur ?? tok.dur.carry);
  return (
    <>
      {shell(
        c.rect,
        <>
          <div style={{ position: 'absolute', left: 0, top: 0, opacity: c.outA }}>{A}</div>
          <div style={{ position: 'absolute', left: 0, top: 0, opacity: c.inB }}>{B}</div>
        </>,
      )}
    </>
  );
};

const CamContext = createContext<{ x: number; y: number; z: number }>({ x: W / 2, y: H / 2, z: 1 });

/**
 * Camera: one big canvas, a camera that glides between stops (hold at least 1.5 s at each). Directional blur up to 3 px while it moves
 * fast. Children use global canvas coordinates; wrap one in `<Layer factor={0.6}>` to give it parallax (it moves less than the camera,
 * so it reads as farther away). Use it for a run of 4 or more beats that belong to one map.
 */
export const Camera: React.FC<{ t: number; keys: CamKey[]; move?: number; children?: React.ReactNode }> = ({ t, keys, move = 0.6, children }) => {
  const tok = useTokens();
  const { fps } = useVideoConfig();
  const c = cameraAt(keys, t, move, W, H);
  const [bx, by] = speedBlur((tt) => {
    const q = cameraAt(keys, tt, move, W, H);
    return [q.x * q.z, q.y * q.z];
  }, t, fps, { ...tok, motionBlur: { k: 0.003, max: 3 } });
  return (
    <CamContext.Provider value={c}>
      <MotionBlur bx={bx} by={by} style={fill({ transformOrigin: '0 0', transform: `translate(${W / 2}px, ${H / 2}px) scale(${c.z}) translate(${-c.x}px, ${-c.y}px)` })}>
        {children}
      </MotionBlur>
    </CamContext.Provider>
  );
};

/** a child of a Camera that moves `factor` of the camera's travel (1 = fixed to the canvas, 0 = fixed to the frame) */
export const Layer: React.FC<{ factor?: number; children?: React.ReactNode }> = ({ factor = 1, children }) => {
  const c = useContext(CamContext);
  return <div style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, transform: `translate(${(1 - factor) * (c.x - W / 2)}px, ${(1 - factor) * (c.y - H / 2)}px)` }}>{children}</div>;
};
