// Every scene the renderer can draw. Each one takes its length (seconds), its frame (video) and
// its look (theme) from its props, so a shot always matches the timeline it goes into.
import React from 'react';
import { Composition } from 'remotion';

import { Card } from './Card';
import { Focus } from './Focus';
import { Video } from './theme';

const STUDIO: Video = { width: 1920, height: 1080, fps: 30 };

type Defaults = { seconds: number; video?: Video } & Record<string, unknown>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const scenes: [string, React.FC<any>, Defaults][] = [
  ['Card', Card, { seconds: 4, lines: [{ text: 'A card' }] }],
  ['Focus', Focus, { seconds: 4, video: undefined, fit: { x: 0, y: 0, w: 1920, h: 1080 }, samples: [] }],
];

export const Root: React.FC = () => (
  <>
    {scenes.map(([id, component, defaults]) => (
      <Composition
        key={id}
        id={id}
        component={component}
        width={STUDIO.width}
        height={STUDIO.height}
        fps={STUDIO.fps}
        durationInFrames={Math.round(defaults.seconds * STUDIO.fps)}
        defaultProps={defaults}
        calculateMetadata={({ props }) => {
          const v = (props.video as Video | undefined) ?? STUDIO;
          return { width: v.width, height: v.height, fps: v.fps, durationInFrames: Math.max(1, Math.round((props.seconds as number) * v.fps)) };
        }}
      />
    ))}
  </>
);
