// Lines that stack one at a time, left aligned, each at its own moment (timed to the voice). For the odds
// before a result, a short list of what went wrong, or the few points of one idea. Keep each line to a few words.
import React from 'react';

import { In, Frame, Heading } from './parts';
import { stack } from './layout.mjs';
import { useT } from './common';
import { Theme, TIMING, useTheme } from './theme';

export type LinesLine = { text: string; at?: number; tone?: 'ink' | 'dim' | 'match' | 'fail' | 'accent' };
export type LinesProps = {
  lines: LinesLine[];
  /** seconds between lines that have no `at` of their own */
  step?: number;
  /** a small heading at the top; a made-up picture says "illustration" here */
  heading?: string;
  theme?: Partial<Theme>;
  seconds: number;
};

export const Lines: React.FC<LinesProps> = ({ lines, step = TIMING.step, heading, theme }) => {
  const t = useT();
  const th = useTheme(theme);
  const boxes = stack(lines.map((l) => l.text), { w: 1520, margin: heading ? 200 : 140 });
  return (
    <Frame theme={th}>
      <Heading text={heading} t={t} theme={th} />
      {lines.map((l, i) => (
        <In key={i} t={t} at={l.at ?? 0.25 + i * step} x={-30} y={0} style={{ position: 'absolute', left: 200, width: 1520, top: boxes[i].y, color: th.colors[l.tone ?? 'ink'], fontSize: boxes[i].size, lineHeight: 1.25, fontWeight: 600 }}>
          {l.text}
        </In>
      ))}
    </Frame>
  );
};
