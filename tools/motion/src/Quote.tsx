// A quote: who said it (and when), and the words, coming in a few at a time and never faster than the voice
// could introduce them. After the last word, chosen phrases light up and the rest steps back (dim-and-mark: a designed text
// hold, never footage). `source` says where the words are copied from (a log, a file, a message id): it is required and checked
// (QA rule quote-source), and it is not drawn, because the voice or the heading says where it comes from when the viewer needs to know.
// Built on the kit: words land tracked and blur-to-sharp, on the voice's word times (the `times` prop) when there are some.
import React from 'react';

import { reveal, useT } from './common';
import { Enter, dimLevel, markK, onVoice, revealStyle, startsFor, useTokens } from './kit';
import type { Tokens } from './kit';
import { fitSize, RATIO } from '../lib/layout.mjs';
import { doneAt, markedWords } from '../lib/quoteMarks.mjs';
import { Scene } from './sceneKit';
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
  /** the voice's word times for this shot, from the build: [{ word, at }] in seconds from the shot start */
  times?: { word: string; at: number }[];
  tokens?: Partial<Tokens>;
  theme?: Partial<Theme>;
  seconds: number;
};

const Body: React.FC<{ t: number; th: Theme } & Omit<QuoteProps, 'theme' | 'tokens' | 'seconds' | 'source'>> = ({ t, th, text, who, time, highlight = [], tone, wps = 6, face = 'sans', times }) => {
  const tok = useTokens();
  const words = text.split(/\s+/).filter(Boolean);
  const start = 0.4;
  const voice = startsFor(text, times).starts;
  const starts = words.map((_, i) => (voice[i] !== undefined ? onVoice(voice[i] as number, tok.stagger.voiceLead) : start + i / wps));
  const litAt = Math.max(doneAt(words.length, { start, wps }), ...starts) + 0.3;
  const lit = reveal(t, litAt, 0.4);
  const mark = markK(t, litAt, undefined, 0.3);
  const marks = markedWords(words, highlight);
  const color = tone ? th.colors[tone] : th.highlight.quote;
  const family = face === 'mono' ? th.mono : th.font;
  // full height: the box is the frame less a 4 percent margin each side; a short quote is set as big as the width lets it
  const size = fitSize(text, { w: 1500, h: 760, max: 132, min: 40, lh: 1.35, ratio: RATIO[face] });
  return (
    <div style={{ position: 'absolute', left: 200, width: 1520, top: 0, height: 1080, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 48 }}>
      <Enter t={t} at={0} kind="label" dy={10} style={{ position: 'relative', width: 'auto', height: 'auto' }}>
        <div style={{ display: 'flex', gap: 36, alignItems: 'baseline', fontSize: 40, color: th.colors.dim }}>
          <span style={{ color: th.colors.ink, fontWeight: 600 }}>{who}</span>
          {time ? <span style={{ fontFamily: th.mono }}>{time}</span> : null}
        </div>
      </Enter>
      <div style={{ fontFamily: family, fontSize: size, lineHeight: 1.35, color: th.colors.ink, width: 1500 }}>
        <span style={{ color: th.colors.dim, opacity: revealOpacity(t, starts[0], tok) }}>{'“'}</span>
        {words.map((w, i) => {
          const marked = marks.has(i);
          const dimmed = highlight.length > 0 && !marked ? dimLevel(mark, tok.dim) : 1;
          return (
            <React.Fragment key={i}>
              <span style={{ ...revealStyle(t, starts[i], [...w].length, tok), color: marked && lit > 0 ? color : undefined, opacity: revealOpacity(t, starts[i], tok) * dimmed }}>{w}</span>
              {i < words.length - 1 ? ' ' : ''}
            </React.Fragment>
          );
        })}
        <span style={{ color: th.colors.dim, opacity: t >= starts[words.length - 1] ? 1 : 0 }}>{'”'}</span>
      </div>
    </div>
  );
};

const revealOpacity = (t: number, s: number, tok: Tokens) => Math.min(1, Math.max(0, (t - s) / tok.text.opacitySec));

export const Quote: React.FC<QuoteProps> = ({ text, who, time, highlight, tone, wps, face, times, tokens, theme }) => {
  const t = useT();
  const th = useTheme(theme);
  return (
    <Scene theme={th} tokens={tokens}>
      <Body t={t} th={th} text={text} who={who} time={time} highlight={highlight} tone={tone} wps={wps} face={face} times={times} />
    </Scene>
  );
};
