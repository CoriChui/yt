// One doodle card coming in over the one backdrop, holding, then leaving. The card is a picture with its own border (a png from the
// motion list). Nothing else on screen unless a heading is given.
// Built on the kit: the card comes in as a card (calm curve, blur to sharp, shadow growing behind the move) and drifts slowly while it
// holds; it leaves on an ease-in slide or a fade. Only small tiles bounce in the kit, so `pop.enter` 'pop' and 'rise' both land flat here.
import React from 'react';
import { Img, staticFile } from 'remotion';

import { useT } from './common';
import { Enter, mv, ramp, useTokens } from './kit';
import type { Tokens } from './kit';
import { type PopProps } from './Focus';
import { exitStart } from '../lib/popMotion.mjs';
import { doodleExtent } from '../lib/heading.mjs';
import { Fit, Heading, Scene } from './sceneKit';
import { Theme, useTheme } from './theme';

export type DoodleProps = {
  /** `hold` is optional: left out, the card leaves as the shot ends (so the stage is never empty at the end) */
  pop: Omit<PopProps, 'hold'> & { hold?: number };
  /** a small heading at the top; a made-up picture says "illustration" here */
  heading?: string;
  tokens?: Partial<Tokens>;
  theme?: Partial<Theme>;
  seconds: number;
};

const Body: React.FC<{ t: number; th: Theme; pop: DoodleProps['pop']; heading?: string; seconds: number }> = ({ t, th, pop, heading, seconds }) => {
  const tok = useTokens();
  const p = { exit: 'slide-right' as const, ...pop };
  const fade = p.exit === 'fade';
  const exitSec = fade ? tok.fade.card : tok.dur.wipe + 0.1;
  const out = exitStart(p, seconds, exitSec);
  const slide = p.exit === 'slide-right';
  // the exit: an ease-in slide off the right edge, or a plain fade
  const gone = slide ? mv(t, out, exitSec, 'wipe') : 0;
  const alpha = fade ? 1 - ramp(t, out, out + tok.fade.card) : 1;
  const h = p.h * 1080;
  if (t > out + 1 || alpha <= 0) return <Heading text={heading} t={t} theme={th} />;
  return (
    <>
      <Fit extent={doodleExtent(p)} heading={heading}>
      <Enter t={t} at={p.at} kind="card" dy={30} scale={0.94} style={{ opacity: alpha, translate: `${gone * 2400}px 0px` }}>
        <Img src={staticFile(p.image)} style={{ position: 'absolute', left: p.x * 1920, top: p.y * 1080, height: h, transform: `translate(-50%, -50%) rotate(${p.tilt}deg)`, filter: 'drop-shadow(0 34px 44px rgba(0,0,0,0.7)) drop-shadow(0 6px 10px rgba(0,0,0,0.5))' }} />
      </Enter>
      </Fit>
      <Heading text={heading} t={t} theme={th} />
    </>
  );
};

export const Doodle: React.FC<DoodleProps> = ({ pop, heading, tokens, theme, seconds }) => {
  const t = useT();
  const th = useTheme(theme);
  return (
    <Scene theme={th} tokens={tokens}>
      <Body t={t} th={th} pop={pop} heading={heading} seconds={seconds} />
    </Scene>
  );
};
