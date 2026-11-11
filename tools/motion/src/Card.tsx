// A plain card: an optional heading and one to four lines, each coming in at its own time (timed to
// the voice with `at`, or one `step` apart). Sizes follow the frame, colours and the font follow the
// theme. A made-up picture says "illustration" in its heading (AGENTS.md); honesty checks it.
import React from 'react';
import { AbsoluteFill, useVideoConfig } from 'remotion';

import { reveal, useT } from './common';
import { Backdrop } from './parts';
import { Theme, TIMING, useTheme } from './theme';

export type CardLine = { text: string; at?: number; tone?: 'ink' | 'dim' | 'match' | 'fail' | 'accent' };
export type CardProps = {
  heading?: string;
  lines: CardLine[];
  step?: number;
  theme?: Partial<Theme>;
  seconds: number;
};

export const Card: React.FC<CardProps> = ({ heading, lines, step = TIMING.step, theme }) => {
  const t = useT();
  const { height } = useVideoConfig();
  const th = useTheme(theme);
  const size = height * (lines.length === 1 ? 0.075 : 0.055);
  const start = 0.25;
  return (
    <AbsoluteFill style={{ fontFamily: th.font, justifyContent: 'center', alignItems: 'center', gap: size * 0.6 }}>
      <Backdrop theme={th} />
      {heading ? (
        <div style={{ position: 'absolute', top: height * 0.1, color: th.colors.dim, fontSize: height * 0.03, letterSpacing: '0.08em', textTransform: 'uppercase', opacity: reveal(t, 0.1, 0.4) }}>{heading}</div>
      ) : null}
      {lines.map((l, i) => {
        const a = reveal(t, l.at ?? start + i * step, 0.5);
        return (
          <div key={i} style={{ color: th.colors[l.tone ?? 'ink'], fontSize: size, fontWeight: 600, opacity: a, transform: `translateY(${(1 - a) * size * 0.3}px)`, textAlign: 'center', maxWidth: '80%' }}>
            {l.text}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};
