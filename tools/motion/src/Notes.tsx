// Real documents sliding in: one or two sheets of paper with lines copied from real files, each tilting in
// from its own side, one short phrase lit like a marker. Nobody has to read them: they say "these are real
// documents". Words on the cover list (private text) are hidden under a solid patch in the sheet's colour.
// The lines come from the motion list, copied from the files; nothing is written for the picture.
import React from 'react';
import { interpolate } from 'remotion';

import { easeOut, reveal, useT } from './common';
import { Frame, Heading } from './parts';
import { pieces, sheetSize } from './notesText.mjs';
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
  theme?: Partial<Theme>;
  seconds: number;
};

export const Notes: React.FC<NotesProps> = ({ pages, cover = [], glowAt = 1.5, heading, theme }) => {
  const t = useT();
  const th = useTheme(theme);
  const single = pages.length === 1;
  const S = sheetSize(pages.length);
  const lit = reveal(t, glowAt, 0.5);
  return (
    <Frame theme={th}>
      <Heading text={heading} t={t} theme={th} />
      {!single ? <div style={{ position: 'absolute', left: 958, top: 150, width: 3, height: 780, backgroundImage: `linear-gradient(${th.colors.line} 50%, transparent 50%)`, backgroundSize: '3px 16px', opacity: reveal(t, 0.2, 0.4) }} /> : null}
      {pages.map((p, i) => {
        const at = p.at ?? 0.2 + i * 0.8;
        const k = interpolate(t, [at, at + 0.6], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: easeOut });
        const from = p.from ?? (i === 0 ? 'left' : 'right');
        const dir = from === 'left' ? -1 : 1;
        const restX = single ? (1920 - S.w) / 2 : from === 'left' ? 960 - 60 - S.w : 960 + 60;
        const tilt = (single ? -1 : dir) * (1.6 + (1 - k) * 8);
        return (
          <div key={i} style={{ position: 'absolute', left: restX + dir * (1 - k) * 900, top: (1080 - S.h) / 2 + (i % 2) * 24, width: S.w, height: S.h, rotate: `${tilt}deg`, opacity: Math.min(1, k * 3), background: th.paper.sheet, borderRadius: 8, boxShadow: '0 24px 70px rgba(0,0,0,0.55)', padding: S.pad, boxSizing: 'border-box', overflow: 'hidden' }}>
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
          </div>
        );
      })}
    </Frame>
  );
};
