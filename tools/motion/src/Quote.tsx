// A quote: who said it (and when), and the words, coming in a few at a time and never faster than the voice
// could introduce them. After the last word, chosen phrases light up. `source` says where the words are copied
// from (a log, a file, a message id): it is required and checked (QA rule quote-source), and it is not drawn,
// because the voice or the heading says where it comes from when the viewer needs to know.
import React from 'react';

import { In, Frame } from './parts';
import { fitSize, RATIO } from './layout.mjs';
import { doneAt, markedWords, wordsShown } from './quoteMarks.mjs';
import { reveal, useT } from './common';
import { Theme, useTheme } from './theme';

export type QuoteProps = {
  text: string;
  /** who said it */
  who: string;
  /** when, as it is in the record ("15:04") */
  time?: string;
  /** where the words are copied from: a file, a log line, a message id. Required, not drawn. */
  source: string;
  /** phrases that light up after the quote is in (exact words) */
  highlight?: string[];
  /** the colour of the lit phrases, a colour name from the theme; the theme's quote colour when left out */
  tone?: 'match' | 'fail' | 'accent' | 'ink';
  /** words a second */
  wps?: number;
  /** the face of the words: sans, or mono for text copied from a terminal */
  face?: 'sans' | 'mono';
  theme?: Partial<Theme>;
  seconds: number;
};

export const Quote: React.FC<QuoteProps> = ({ text, who, time, highlight = [], tone, wps = 6, face = 'sans', theme }) => {
  const t = useT();
  const th = useTheme(theme);
  const words = text.split(/\s+/).filter(Boolean);
  const start = 0.4;
  const shown = wordsShown(t, { start, wps, total: words.length });
  const lit = reveal(t, doneAt(words.length, { start, wps }) + 0.2, 0.4);
  const marks = markedWords(words, highlight);
  const color = tone ? th.colors[tone] : th.highlight.quote;
  const family = face === 'mono' ? th.mono : th.font;
  const size = fitSize(text, { w: 1500, h: 560, max: 88, min: 40, lh: 1.35, ratio: RATIO[face] });
  return (
    <Frame theme={th}>
      <div style={{ position: 'absolute', left: 200, width: 1520, top: 0, height: 1080, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 48 }}>
        <In t={t} at={0} dur={0.3} y={0} style={{ display: 'flex', gap: 36, alignItems: 'baseline', fontSize: 40, color: th.colors.dim }}>
          <span style={{ color: th.colors.ink, fontWeight: 600 }}>{who}</span>
          {time ? <span style={{ fontFamily: th.mono }}>{time}</span> : null}
        </In>
        <div style={{ fontFamily: family, fontSize: size, lineHeight: 1.35, color: th.colors.ink, width: 1500 }}>
          <span style={{ color: th.colors.dim }}>{'“'}</span>
          {words.map((w, i) => (
            <span key={i} style={{ opacity: i < shown ? 1 : 0, color: marks.has(i) && lit > 0 ? color : undefined }}>
              {w}
              {i < words.length - 1 ? ' ' : ''}
            </span>
          ))}
          <span style={{ color: th.colors.dim, opacity: shown >= words.length ? 1 : 0 }}>{'”'}</span>
        </div>
      </div>
    </Frame>
  );
};
