// Lines that stack one at a time, left aligned, each at its own moment (timed to the voice). For the odds
// before a result, a short list of what went wrong, or the few points of one idea. Keep each line to a few words.
// Built on the kit: each line comes in as tracked, blur-to-sharp words on the voice's word times (the `times` prop) or on its
// own `at` or the step; the stack is set tall enough to fill the frame height; the content drifts slowly while it holds.
import React from 'react';

import { useT } from './common';
import { Words, onVoice, startsFor, useTokens } from './kit';
import type { Tokens } from './kit';
import { stack } from '../lib/layout.mjs';
import { contentArea } from '../lib/heading.mjs';
import { Heading, Scene } from './sceneKit';
import { Theme, TIMING, useTheme } from './theme';

export type LinesLine = { text: string; at?: number; tone?: 'ink' | 'dim' | 'match' | 'fail' | 'accent' };
export type LinesProps = {
  lines: LinesLine[];
  /** seconds between lines that have no `at` of their own (and no word time from the voice) */
  step?: number;
  /** a small heading at the top; a made-up picture says "illustration" here */
  heading?: string;
  /** the voice's word times for this shot, from the build: [{ word, at }] in seconds from the shot start */
  times?: { word: string; at: number }[];
  tokens?: Partial<Tokens>;
  theme?: Partial<Theme>;
  seconds: number;
};

const Body: React.FC<{ t: number; th: Theme } & Pick<LinesProps, 'lines' | 'step' | 'heading' | 'times'>> = ({ t, th, lines, step = TIMING.step, heading, times }) => {
  const tok = useTokens();
  // full height: the stack spans 92 percent of the frame, set bigger when the list is short
  // (a heading takes a band at the top, see heading.mjs: the stack fills what is left)
  const area = contentArea(heading);
  const boxes = stack(lines.map((l) => l.text), { w: 1520, h: area.h, margin: 0, grow: true }).map((b) => ({ ...b, y: b.y + area.y0 }));
  let from = 0;
  return (
    <>
      <Heading text={heading} t={t} theme={th} />
      {lines.map((l, i) => {
        const found = startsFor(l.text, times, from);
        from = found.next;
        const voice = found.starts.find((s) => s !== undefined);
        const at = l.at ?? (voice !== undefined ? onVoice(voice, tok.stagger.voiceLead) : 0.25 + i * step);
        // a word with a voice time lands on it; the rest follow the line's own start
        const per = l.at === undefined && found.starts.every((s) => s !== undefined) ? found.starts.map((s) => onVoice(s as number, tok.stagger.voiceLead)) : undefined;
        return (
          <div key={i} style={{ position: 'absolute', left: 200, width: 1520, top: boxes[i].y, color: th.colors[l.tone ?? 'ink'], fontSize: boxes[i].size, lineHeight: 1.25, fontWeight: 600 }}>
            <Words t={t} at={at} times={per} step={0.06} text={l.text} />
          </div>
        );
      })}
    </>
  );
};

export const Lines: React.FC<LinesProps> = ({ lines, step, heading, times, tokens, theme }) => {
  const t = useT();
  const th = useTheme(theme);
  return (
    <Scene theme={th} tokens={tokens}>
      <Body t={t} th={th} lines={lines} step={step} heading={heading} times={times} />
    </Scene>
  );
};
