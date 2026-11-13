// Real documents sliding in: one or two sheets of paper with lines copied from real files, each tilting in
// from its own side, one short phrase lit like a marker. Nobody has to read them: they say "these are real
// documents". Words on the cover list (private text) are hidden under a solid patch in the sheet's colour.
// The lines come from the motion list, copied from the files; nothing is written for the picture.
// Built on the kit: each sheet is a layered surface that comes in as a big card (blur to sharp, shadow growing behind the move),
// the marker sweeps on the in-out curve, and the pair drifts slowly while it holds. The sheets are as tall as the frame allows.
import React from 'react';

import { useT } from './common';
import { Enter, Surface, mv, ramp, useTokens } from './kit';
import type { Tokens } from './kit';
import { pieces, sheetSize } from '../lib/notesText.mjs';
import { notesExtent } from '../lib/heading.mjs';
import { Fit, Heading, Scene } from './sceneKit';
import { Theme, useTheme } from './theme';

export type NotesPage = {
  /** the file the lines are copied from, shown small on the sheet's head */
  file?: string;
  lines: string[];
  /** one short phrase to light, found in the lines */
  glow?: string;
  /** which side it slides in from (one sheet sits in the middle and ignores it) */
  from?: 'left' | 'right';
  /** when it lands, in seconds */
  at?: number;
};

export type NotesProps = {
  pages: NotesPage[];
  /** words to hide wherever they appear (private text): a solid patch in the sheet's colour */
  cover?: string[];
  /** when the phrase lights, in seconds */
  glowAt?: number;
  heading?: string;
  tokens?: Partial<Tokens>;
  theme?: Partial<Theme>;
  seconds: number;
};

const Body: React.FC<{ t: number; th: Theme } & Pick<NotesProps, 'pages' | 'cover' | 'glowAt' | 'heading'>> = ({ t, th, pages, cover = [], glowAt = 1.5, heading }) => {
  const tok = useTokens();
  const single = pages.length === 1;
  const S = sheetSize(pages.length);
  const lit = mv(t, glowAt, 0.5, 'inOut');
  return (
    <>
      <Heading text={heading} t={t} theme={th} />
      <Fit extent={notesExtent(pages.length)} heading={heading}>
      {!single ? <div style={{ position: 'absolute', left: 958, top: 120, width: 3, height: 840, backgroundImage: `linear-gradient(${th.colors.line} 50%, transparent 50%)`, backgroundSize: '3px 16px', opacity: ramp(t, 0.2, 0.6) }} /> : null}
      {pages.map((p, i) => {
        const at = p.at ?? 0.2 + i * 0.8;
        const k = mv(t, at, tok.dur.dolly, 'dolly');
        const from = p.from ?? (i === 0 ? 'left' : 'right');
        const dir = from === 'left' ? -1 : 1;
        const restX = single ? (1920 - S.w) / 2 : from === 'left' ? 960 - 60 - S.w : 960 + 60;
        const top = (1080 - S.h) / 2 + (i % 2) * 24;
        const tilt = (single ? -1 : dir) * (1.6 + (1 - k) * 8);
        return (
          <Enter key={i} t={t} at={at} kind="big" dx={dir * 900} dy={0} dur={tok.dur.dolly} box={{ x: restX, y: top, w: S.w, h: S.h }} style={{ rotate: `${tilt}deg` }}>
            <Surface theme={th} x={restX} y={top} w={S.w} h={S.h} level={2} radius={8} overflow="hidden" style={{ background: th.paper.sheet, border: 'none', padding: S.pad, boxSizing: 'border-box' }}>
              <div style={{ fontFamily: th.mono, fontSize: S.font * 0.8, color: th.paper.graphite, paddingBottom: 14, marginBottom: 20, borderBottom: `2px solid ${th.paper.rule}`, minHeight: S.font * 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.file ?? ''}</div>
              <div style={{ fontFamily: th.mono, fontSize: S.font, lineHeight: S.lh, color: th.paper.ink, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {p.lines.map((ln, j) => (
                  <div key={j} style={{ minHeight: S.font * S.lh }}>
                    {pieces(ln, p.glow ?? '', cover).map((s, m) => (
                      <span
                        key={m}
                        style={
                          s.covered
                            ? { background: th.paper.sheet, color: 'transparent', boxShadow: `0 0 0 3px ${th.paper.sheet}` }
                            : s.lit
                              ? { backgroundImage: `linear-gradient(${th.highlight.point}, ${th.highlight.point})`, backgroundRepeat: 'no-repeat', backgroundSize: `${lit * 100}% 100%`, padding: '0 4px' }
                              : undefined
                        }
                      >
                        {s.text}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </Surface>
          </Enter>
        );
      })}
      </Fit>
    </>
  );
};

export const Notes: React.FC<NotesProps> = ({ pages, cover, glowAt, heading, tokens, theme }) => {
  const t = useT();
  const th = useTheme(theme);
  return (
    <Scene theme={th} tokens={tokens}>
      <Body t={t} th={th} pages={pages} cover={cover} glowAt={glowAt} heading={heading} />
    </Scene>
  );
};
