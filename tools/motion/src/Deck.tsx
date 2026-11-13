// A deck of cards: one at a time in front, the rest peeking out behind. Each card has a picture or a clip, a
// title and an optional line. The next card comes forward at its `at` (timed to the voice); the first is in
// front when the deck slides in. Keep titles to a few words.
// Built on the kit, on the one backdrop: the deck arrives as one big card from the camera (layered surfaces, blur to sharp), each card that comes
// forward pulses its edge once, and the whole deck drifts slowly while it holds. The card is as tall as the frame allows.
import React from 'react';
import { Img, OffthreadVideo, Sequence, staticFile, useVideoConfig } from 'remotion';

import { useT } from './common';
import { CARD, deckPose, deckProgress } from '../lib/deck.mjs';
import { Enter, Surface, bump, onVoice, startsFor, useTokens } from './kit';
import type { Tokens } from './kit';
import { fitSize } from '../lib/layout.mjs';
import { deckExtent } from '../lib/heading.mjs';
import { Fit, Heading, Scene } from './sceneKit';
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
  /** seconds between cards that have no `at` of their own (and no word time from the voice) */
  step?: number;
  /** a small heading at the top; a made-up picture says "illustration" here */
  heading?: string;
  /** the voice's word times for this shot, from the build: [{ word, at }] in seconds from the shot start */
  times?: { word: string; at: number }[];
  tokens?: Partial<Tokens>;
  theme?: Partial<Theme>;
  seconds: number;
};

const PAD = 60;
const MEDIA_H = 540;

const Body: React.FC<{ t: number; th: Theme } & Pick<DeckProps, 'cards' | 'step' | 'heading' | 'times'>> = ({ t, th, cards, step = 1.6, heading, times }) => {
  const { fps } = useVideoConfig();
  const tok = useTokens();
  // a card comes forward when its title is spoken (the voice's word time), else at its `at`, else one step after the last
  let from = 0;
  const ats = cards.map((c, i) => {
    const found = startsFor(c.title, times, from);
    from = found.next;
    const voice = found.starts.find((s) => s !== undefined);
    return c.at ?? (i === 0 ? 0 : voice !== undefined ? onVoice(voice, tok.stagger.voiceLead) + 0.4 : 0.8 + i * step);
  });
  // never earlier than the card before it
  ats.forEach((a, i) => { if (i > 1 && a <= ats[i - 1]) ats[i] = ats[i - 1] + 0.4; });
  const prog = deckProgress(t, [-10, ...ats.slice(1)]);
  const inner = CARD.w - 2 * PAD;
  return (
    <>
      <Heading text={heading} t={t} theme={th} />
      <Fit extent={deckExtent()} heading={heading}>
      <Enter t={t} at={0} kind="big" dy={900} scale={1}>
        {cards
          .map((c, i) => ({ c, i, pose: deckPose(i - prog) }))
          .filter(({ i }) => i - prog > -1)
          .sort((a, b) => b.i - a.i)
          .map(({ c, i, pose }) => {
            const pulse = i > 0 && i - prog < 0.5 ? bump(t, ats[i] - 0.05, 0.5) : 0;
            return (
              <Surface
                key={i}
                theme={th}
                x={CARD.left}
                y={CARD.top}
                w={CARD.w}
                h={CARD.h}
                level={3}
                radius={28}
                accent={pulse > 0 ? th.colors.accent : undefined}
                pulse={pulse}
                overflow="hidden"
                style={{ translate: `${pose.x}px ${pose.y}px`, rotate: `${pose.rot}deg`, opacity: pose.opacity }}
              >
                <div style={{ position: 'absolute', inset: 0, background: 'rgb(0, 0, 0)', opacity: pose.shade, zIndex: 2 }} />
                <div style={{ position: 'absolute', inset: 0, padding: PAD }}>
                  <div style={{ position: 'relative', width: inner, height: MEDIA_H, borderRadius: 12, overflow: 'hidden', background: th.colors.bg }}>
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
              </Surface>
            );
          })}
      </Enter>
      </Fit>
    </>
  );
};

export const Deck: React.FC<DeckProps> = ({ cards, step, heading, times, tokens, theme }) => {
  const t = useT();
  const th = useTheme(theme);
  return (
    <Scene theme={th} tokens={tokens}>
      <Body t={t} th={th} cards={cards} step={step} heading={heading} times={times} />
    </Scene>
  );
};
