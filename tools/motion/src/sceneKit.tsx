// Pieces the generic scenes share on top of the kit: the heading, and the scene shell (backdrop, drift, grain, tokens).
import React from 'react';

import { Enter, Stage, Words } from './kit';
import type { Tokens } from './kit';
import { fitToArea } from '../lib/heading.mjs';
import { Theme } from './theme';

/** A small heading at the top of the design box (a made-up picture says "illustration" here). It comes in as a label: blur to sharp, a short rise. */
export const Heading: React.FC<{ text?: string; t: number; theme: Theme; at?: number }> = ({ text, t, theme, at = 0.1 }) =>
  text ? (
    <Enter t={t} at={at} kind="label" dy={10} style={{ pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', left: 160, right: 160, top: 56, textAlign: 'center', color: theme.colors.ink, fontSize: 34, letterSpacing: '0.08em', textTransform: 'uppercase', textShadow: '0 2px 12px rgba(0,0,0,0.5)' }}>
        <Words t={t} at={at} step={0.05} text={text} />
      </div>
    </Enter>
  ) : null;

/** Content that has to sit under the heading: moved and shrunk (about its top left) so its vertical `extent` fits the band left below the heading. Without a heading it changes nothing. */
export const Fit: React.FC<{ extent: { y0: number; y1: number }; heading?: string; children: React.ReactNode }> = ({ extent, heading, children }) => {
  const { s, ty } = fitToArea(extent, heading);
  if (s === 1 && ty === 0) return <>{children}</>;
  return <div style={{ position: 'absolute', inset: 0, transformOrigin: '960px 0px', transform: `translateY(${ty}px) scale(${s})` }}>{children}</div>;
};

/** The shell every kit scene sits in: the one backdrop, the drift on the content, the grain, the token table. */
export const Scene: React.FC<{ theme: Theme; tokens?: Partial<Tokens>; drift?: number; peak?: boolean; children: React.ReactNode }> = ({ theme, tokens, drift, peak, children }) => (
  <Stage theme={theme} tokens={tokens} drift={drift} peak={peak}>
    {children}
  </Stage>
);
