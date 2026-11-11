// A stand-in: a simple drawn picture for footage that is not recorded yet (for example a four-pane layout with moving text).
// Its heading always reads "STAND-IN, illustration: <what>" (standin.mjs), it never takes a file:, dir: or frame: prop
// (lib/props.mjs refuses one), and it sits on the one backdrop with the kit's surfaces and text. Nothing here is footage.
// Motion: each pane comes in on its own beat, its caption rises and settles, and a soft light sweeps each pane over and over,
// so nothing holds still for more than a moment.
import React from 'react';

import { useT } from './common';
import { Enter, Surface, Words, alpha, mv, useTokens } from './kit';
import type { Tokens } from './kit';
import { Heading, Scene } from './sceneKit';
import { Theme, useTheme } from './theme';
import { paneBoxes, standInHeading } from './standin.mjs';

export type StandInProps = {
  panes: number;
  captions: string[];
  forWhat: string;
  line?: string;
  tokens?: Partial<Tokens>;
  theme?: Partial<Theme>;
  seconds: number;
};

const LINE_H = 96;
const SWEEP = 2.8; // seconds for one pass of the light across a pane

const Body: React.FC<{ t: number; th: Theme } & Pick<StandInProps, 'panes' | 'captions' | 'forWhat' | 'line'>> = ({ t, th, panes, captions, forWhat, line }) => {
  useTokens();
  const heading = standInHeading(forWhat);
  const boxes = paneBoxes(panes, heading, line ? LINE_H + 24 : 0);
  return (
    <>
      <Heading text={heading} t={t} theme={th} />
      {boxes.map((b, i) => {
        const at = 0.3 + i * 0.35;
        // the light crosses the pane from left to right, each pane a little behind the one before it
        const u = (((t - at - i * 0.2) % SWEEP) + SWEEP) % SWEEP / SWEEP;
        const bar = Math.max(0, Math.min(1, mv(t, at + 0.2, 0.5, 'out')));
        const rise = Math.sin((t - at) * 1.6 + i) * 5;
        return (
          <Enter key={i} t={t} at={at} kind="card" dy={26} scale={0.97}>
            <Surface theme={th} x={b.x} y={b.y} w={b.w} h={b.h} level={2} radius={24} accent={th.colors.accent} dashed overflow="hidden">
              <div style={{ position: 'absolute', top: 0, bottom: 0, width: b.w * 0.22, left: -b.w * 0.22 + u * b.w * 1.44, background: `linear-gradient(90deg, rgba(255,255,255,0), ${alpha(th.colors.accent, 0.16)}, rgba(255,255,255,0))` }} />
              <div style={{ position: 'absolute', left: 36, right: 36, top: 36, height: 14, borderRadius: 7, background: alpha(th.colors.ink, 0.12), transformOrigin: 'left center', transform: `scaleX(${0.35 + 0.4 * bar})` }} />
              <div style={{ position: 'absolute', left: 36, right: 36, top: 66, height: 14, borderRadius: 7, background: alpha(th.colors.ink, 0.08), transformOrigin: 'left center', transform: `scaleX(${0.2 + 0.3 * bar})` }} />
              <div style={{ position: 'absolute', left: 36, right: 36, top: '50%', transform: `translateY(calc(-50% + ${rise}px))`, textAlign: 'center', color: th.colors.ink, fontSize: panes > 3 ? 44 : 56, lineHeight: 1.2, fontWeight: 600 }}>
                <Words t={t} at={at + 0.25} step={0.06} text={captions[i] ?? ''} />
              </div>
            </Surface>
          </Enter>
        );
      })}
      {line ? (
        <div style={{ position: 'absolute', left: 160, width: 1600, bottom: 43, height: LINE_H, display: 'flex', alignItems: 'center', justifyContent: 'center', color: th.colors.dim, fontSize: 40, fontWeight: 600 }}>
          <Words t={t} at={0.3 + boxes.length * 0.35 + 0.3} step={0.06} text={line} />
        </div>
      ) : null}
    </>
  );
};

export const StandIn: React.FC<StandInProps> = ({ panes, captions, forWhat, line, tokens, theme }) => {
  const t = useT();
  const th = useTheme(theme);
  return (
    <Scene theme={th} tokens={tokens}>
      <Body t={t} th={th} panes={panes} captions={captions} forWhat={forWhat} line={line} />
    </Scene>
  );
};
