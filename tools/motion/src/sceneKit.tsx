// Pieces the generic scenes share on top of the kit: the heading, and the scene shell (backdrop, drift, grain, tokens).
import React from 'react';

import { Enter, Stage, Words } from './kit';
import type { Tokens } from './kit';
import { Theme } from './theme';

/** A small heading at the top of the design box (a made-up picture says "illustration" here). It comes in as a label: blur to sharp, a short rise. */
export const Heading: React.FC<{ text?: string; t: number; theme: Theme; at?: number }> = ({ text, t, theme, at = 0.1 }) =>
  text ? (
    <Enter t={t} at={at} kind="label" dy={10} style={{ pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', left: 160, right: 160, top: 56, textAlign: 'center', color: theme.colors.dim, fontSize: 34, letterSpacing: '0.08em', textTransform: 'uppercase', textShadow: '0 2px 12px rgba(0,0,0,0.5)' }}>
        <Words t={t} at={at} step={0.05} text={text} />
      </div>
    </Enter>
  ) : null;

/** The shell every kit scene sits in: the one backdrop, the drift on the content, the grain, the token table. */
export const Scene: React.FC<{ theme: Theme; tokens?: Partial<Tokens>; drift?: number; peak?: boolean; children: React.ReactNode }> = ({ theme, tokens, drift, peak, children }) => (
  <Stage theme={theme} tokens={tokens} drift={drift} peak={peak}>
    {children}
  </Stage>
);
