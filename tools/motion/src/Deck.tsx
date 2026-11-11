// A deck of cards: one at a time in front, the rest peeking out behind. Each card has a picture or a clip, a
// title and an optional line. The next card comes forward at its `at` (timed to the voice); the first is in
// front when the deck slides in. Keep titles to a few words.
import React from 'react';
import { Img, OffthreadVideo, Sequence, staticFile, useVideoConfig } from 'remotion';

import { CARD, deckPose, deckProgress } from './deck.mjs';
import { fitSize } from './layout.mjs';
import { Frame, Heading } from './parts';
import { reveal, useT } from './common';
import { Theme, useTheme } from './theme';

export type DeckCard = {
  title: string;
  line?: string;
  /** a picture or a clip for the card ("file:~/path"); one of the two */
  image?: string;
  video?: string;
  /** when this card comes to the front, in seconds (the first card is in front from the start) */
  at?: number;
};
export type DeckProps = {
  cards: DeckCard[];
  /** seconds between cards that have no `at` of their own */
  step?: number;
  /** a small heading at the top; a made-up picture says "illustration" here */
  heading?: string;
  theme?: Partial<Theme>;
  seconds: number;
};

const PAD = 60;
const MEDIA_H = 520;

export const Deck: React.FC<DeckProps> = ({ cards, step = 1.6, heading, theme }) => {
  const t = useT();
  const { fps } = useVideoConfig();
  const th = useTheme(theme);
  const ats = cards.map((c, i) => c.at ?? (i === 0 ? 0 : 0.8 + i * step));
  // the deck slides up from below as the shot starts; card 0 is already in front
  const enter = (1 - reveal(t, 0, 0.5)) * 1100;
  const prog = deckProgress(t, [-10, ...ats.slice(1)]);
  const inner = CARD.w - 2 * PAD;
  return (
    <Frame theme={th}>
      <Heading text={heading} t={t} theme={th} />
      <div style={{ position: 'absolute', inset: 0, translate: `0 ${enter}px` }}>
        {cards
          .map((c, i) => ({ c, i, pose: deckPose(i - prog) }))
          .filter(({ i }) => i - prog > -1)
          .sort((a, b) => b.i - a.i)
          .map(({ c, i, pose }) => (
            <div
              key={i}
              style={{ position: 'absolute', left: CARD.left, top: CARD.top, width: CARD.w, height: CARD.h, borderRadius: 28, background: th.colors.panel, boxShadow: '0 40px 100px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.07)', translate: `${pose.x}px ${pose.y}px`, rotate: `${pose.rot}deg`, opacity: pose.opacity, overflow: 'hidden' }}
            >
              <div style={{ position: 'absolute', inset: 0, background: '#000', opacity: pose.shade, zIndex: 2 }} />
              <div style={{ position: 'absolute', inset: 0, padding: PAD }}>
                <div style={{ position: 'relative', width: inner, height: MEDIA_H, borderRadius: 12, overflow: 'hidden', background: th.stage }}>
                  {c.video ? (
                    <Sequence from={Math.round(Math.max(0, ats[i] - 0.4) * fps)}>
                      <OffthreadVideo src={staticFile(c.video)} muted style={{ width: inner, height: MEDIA_H, objectFit: 'cover' }} />
                    </Sequence>
                  ) : c.image ? (
                    <Img src={staticFile(c.image)} style={{ width: inner, height: MEDIA_H, objectFit: 'cover' }} />
                  ) : null}
                </div>
                <div style={{ marginTop: 28, color: th.colors.ink, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.15, fontSize: fitSize(c.title, { w: inner, h: 110, max: 84, min: 40, lh: 1.15 }) }}>{c.title}</div>
                {c.line ? <div style={{ marginTop: 8, color: th.colors.dim, lineHeight: 1.3, fontSize: fitSize(c.line, { w: inner, h: 100, max: 40, min: 28, lh: 1.3 }) }}>{c.line}</div> : null}
              </div>
            </div>
          ))}
      </div>
    </Frame>
  );
};
