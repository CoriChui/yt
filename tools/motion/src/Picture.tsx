// One picture held on screen: it fills the frame ('cover') or sits whole over a blurred, darkened copy of
// itself ('contain', for a portrait picture or one that must not be cropped). Optional: a slow push-in toward
// a point (only for a story peak, see AGENTS.md), and a hand-drawn loop around one part of it, timed to the
// voice. The picture comes from the motion list ("file:~/path.png"); nothing here is drawn or invented.
import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, useVideoConfig } from 'remotion';

import { useT } from './common';
import { Frame, Heading, Loop } from './parts';
import { Theme, useTheme } from './theme';

export type PictureProps = {
  image: string;
  fit?: 'cover' | 'contain';
  /** how far the slow push-in goes by the last frame (0.05 is 5 percent); 0 holds still */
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
  theme?: Partial<Theme>;
  seconds: number;
};

export const Picture: React.FC<PictureProps> = ({ image, fit = 'cover', push = 0, originX = 0.5, originY = 0.5, pixelated, loop, heading, theme, seconds }) => {
  const t = useT();
  const th = useTheme(theme);
  const { width, height } = useVideoConfig();
  const scale = 1 + push * interpolate(t, [0, seconds], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const src = staticFile(image);
  return (
    <AbsoluteFill style={{ backgroundColor: th.stage, overflow: 'hidden' }}>
      {fit === 'contain' ? (
        <Img src={src} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', filter: 'blur(60px) brightness(0.35)', transform: 'scale(1.25)' }} />
      ) : null}
      <Img
        src={src}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: fit, imageRendering: pixelated ? 'pixelated' : 'auto', transform: `scale(${scale})`, transformOrigin: `${originX * 100}% ${originY * 100}%` }}
      />
      {loop ? <Loop t={t} at={loop.at} x={loop.x * width} y={loop.y * height} w={loop.w * width} h={loop.h * height} color={th.highlight[loop.tone ?? 'point']} /> : null}
      {heading ? (
        <Frame theme={{ ...th, stage: 'transparent' }}>
          <Heading text={heading} t={t} theme={th} />
        </Frame>
      ) : null}
    </AbsoluteFill>
  );
};
