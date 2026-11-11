// One picture held on screen: it fills the frame ('cover') or sits whole on the one backdrop at the shot height ('contain', for a
// portrait picture or one that must not be cropped: soft corners, a soft shadow). A designed hold never sits still: it drifts toward
// a point at the config rate (about 0.5 percent a second), or follows `push` (a slow push-in for a story peak, see AGENTS.md).
// Optional: a hand-drawn loop around one part of it, timed to the voice. The picture comes from the motion list ("file:~/path.png");
// nothing here is drawn or invented. `imageSize` is the picture's own size, measured by the renderer, so the corners hug a contained picture.
import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, useVideoConfig } from 'remotion';

import { backdropOf, shotBox, shotRadius, shotShadow } from './backdrop.mjs';
import { useT } from './common';
import { driftRate, mergeTokens } from './kit';
import type { Tokens } from './kit';
import { Backdrop, Frame, Loop } from './parts';
import { contentArea, headingBox } from './heading.mjs';
import { Heading } from './sceneKit';
import { Theme, useTheme } from './theme';

export type PictureProps = {
  image: string;
  fit?: 'cover' | 'contain';
  /** how far the slow push-in goes by the last frame (0.05 is 5 percent); 0 holds at the config drift rate */
  push?: number;
  /** the point the push-in goes toward, as fractions of the frame */
  originX?: number;
  originY?: number;
  /** pixel art stays sharp */
  pixelated?: boolean;
  /** a loop drawn around a part of the picture: its box as fractions of the frame, and when it starts (seconds) */
  loop?: { x: number; y: number; w: number; h: number; at: number; tone?: 'point' | 'fail' | 'pass' };
  /** a small heading at the top; a made-up picture says "illustration" here */
  heading?: string;
  /** the picture's own size in pixels, written by the renderer */
  imageSize?: { w: number; h: number };
  tokens?: Partial<Tokens>;
  theme?: Partial<Theme>;
  seconds: number;
};

export const Picture: React.FC<PictureProps> = ({ image, fit = 'cover', push = 0, originX = 0.5, originY = 0.5, pixelated, loop, heading, imageSize, tokens, theme, seconds }) => {
  const t = useT();
  const th = useTheme(theme);
  const { width, height } = useVideoConfig();
  const tok = mergeTokens(tokens) as Tokens;
  // a push is held to the story-peak cap, a plain hold drifts at the config rate
  const grow = push > 0 ? push * interpolate(t, [0, seconds], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : driftRate(tok) * t;
  const scale = 1 + grow;
  const src = staticFile(image);
  const b = backdropOf(th.backdrop);
  const k = height / 1080;
  // a heading leaves a band at the top: the picture (cover or contain) takes what is left below it, never the heading's place
  const area = headingBox(heading) ? contentArea(heading) : undefined;
  const fallback = area ? { x: 0, y: (area.y0 * height) / 1080, w: width, h: (area.h * height) / 1080 } : { x: 0, y: (height * (1 - b.shotHeight)) / 2, w: width, h: height * b.shotHeight };
  const box = fit === 'contain' ? (imageSize ? shotBox(b, width, height, imageSize.w, imageSize.h, area) : fallback) : area ? fallback : null;
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Backdrop theme={th} />
      <div style={{ position: 'absolute', inset: 0, transform: `scale(${scale})`, transformOrigin: `${originX * 100}% ${originY * 100}%` }}>
        {box ? (
          <Img src={src} style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, objectFit: fit === 'contain' ? 'contain' : 'cover', borderRadius: shotRadius(b, k), boxShadow: shotShadow(b, k), imageRendering: pixelated ? 'pixelated' : 'auto' }} />
        ) : (
          <Img src={src} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', imageRendering: pixelated ? 'pixelated' : 'auto' }} />
        )}
      </div>
      {loop ? <Loop t={t} at={loop.at} x={loop.x * width} y={loop.y * height} w={loop.w * width} h={loop.h * height} color={th.highlight[loop.tone ?? 'point']} /> : null}
      {heading ? (
        <Frame theme={th} bare>
          <Heading text={heading} t={t} theme={th} />
        </Frame>
      ) : null}
    </AbsoluteFill>
  );
};
