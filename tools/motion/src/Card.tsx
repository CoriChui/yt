// A plain card: an optional heading and one to four lines, each coming in at its own time (timed to
// the voice with `at`, or one `step` apart). Colours and the font follow the theme. A made-up picture says
// "illustration" in its heading (AGENTS.md); honesty checks it.
// Built on the kit like the other scenes: the one backdrop, the heading band at the top (heading.mjs), and the lines stacked
// centred on one kit card that spans the frame height (the frame-height rule: a single short line cannot be set that tall,
// so the card is what fills it), each line coming in as tracked, blur-to-sharp words.
import React from 'react';

import { useT } from './common';
import { Enter, Surface, Words, useTokens } from './kit';
import type { Tokens } from './kit';
import { stack } from '../lib/layout.mjs';
import { contentArea } from '../lib/heading.mjs';
import { Heading, Scene } from './sceneKit';
import { Theme, TIMING, useTheme } from './theme';

export type CardLine = { text: string; at?: number; tone?: 'ink' | 'dim' | 'match' | 'fail' | 'accent' };
export type CardProps = {
  heading?: string;
  lines: CardLine[];
  step?: number;
  tokens?: Partial<Tokens>;
  theme?: Partial<Theme>;
  seconds: number;
};

const Body: React.FC<{ t: number; th: Theme } & Pick<CardProps, 'lines' | 'step' | 'heading'>> = ({ t, th, lines, step = TIMING.step, heading }) => {
  useTokens();
  // the card takes everything the heading band leaves; the lines are stacked inside it
  const area = contentArea(heading);
  const card = { x: 160, y: area.y0, w: 1600, h: area.h };
  const pad = 80;
  const boxes = stack(lines.map((l) => l.text), { w: card.w - 2 * pad, h: card.h - 2 * pad, margin: 0, grow: true }).map((b) => ({ ...b, y: b.y + card.y + pad }));
  return (
    <>
      <Heading text={heading} t={t} theme={th} />
      <Enter t={t} at={0.05} kind="card" dy={24} scale={0.97}>
        <Surface theme={th} x={card.x} y={card.y} w={card.w} h={card.h} level={2} radius={28} lift={0.6} />
      </Enter>
      {lines.map((l, i) => (
        <div key={i} style={{ position: 'absolute', left: card.x + pad, width: card.w - 2 * pad, top: boxes[i].y, textAlign: 'center', color: th.colors[l.tone ?? 'ink'], fontSize: boxes[i].size, lineHeight: 1.25, fontWeight: 600 }}>
          <Words t={t} at={l.at ?? 0.25 + i * step} step={0.06} text={l.text} />
        </div>
      ))}
    </>
  );
};

export const Card: React.FC<CardProps> = ({ heading, lines, step, tokens, theme }) => {
  const t = useT();
  const th = useTheme(theme);
  return (
    <Scene theme={th} tokens={tokens}>
      <Body t={t} th={th} lines={lines} step={step} heading={heading} />
    </Scene>
  );
};
