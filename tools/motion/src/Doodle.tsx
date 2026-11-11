// One doodle card popping in over the dark stage (the same pop as a pop-in over footage), holding, then leaving.
// The card is a picture with its own border (a png from the motion list). Dark stage, nothing else on screen
// unless a heading is given.
import React from 'react';
import { AbsoluteFill } from 'remotion';

import { Pop, type PopProps } from './Focus';
import { useT } from './common';
import { Frame, Heading } from './parts';
import { Theme, useTheme } from './theme';

export type DoodleProps = {
  pop: PopProps;
  /** a small heading at the top; a made-up picture says "illustration" here */
  heading?: string;
  theme?: Partial<Theme>;
  seconds: number;
};

export const Doodle: React.FC<DoodleProps> = ({ pop, heading, theme }) => {
  const t = useT();
  const th = useTheme(theme);
  return (
    <AbsoluteFill style={{ backgroundColor: th.stage, overflow: 'hidden' }}>
      <Pop pop={{ exit: 'slide-right', ...pop }} t={t} />
      {heading ? (
        <Frame theme={{ ...th, stage: 'transparent' }}>
          <Heading text={heading} t={t} theme={th} />
        </Frame>
      ) : null}
    </AbsoluteFill>
  );
};
