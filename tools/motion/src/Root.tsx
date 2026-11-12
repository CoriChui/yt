// Every scene the renderer can draw. Each one takes its length (seconds), its frame (format) and
// its look (theme) from its props, so a shot always matches the timeline it goes into.
import React from 'react';
import { Composition } from 'remotion';

import { Card } from './Card';
import { Deck } from './Deck';
import { Doodle } from './Doodle';
import { Focus } from './Focus';
import { Lines } from './Lines';
import { Notes } from './Notes';
import { Picture } from './Picture';
import { Quote } from './Quote';
import { StandIn } from './StandIn';
import { KitPreview } from './kit/Preview';
import { Format } from './theme';

const STUDIO: Format = { width: 1920, height: 1080, fps: 30 };

type Defaults = { seconds: number; format?: Format } & Record<string, unknown>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const scenes: [string, React.FC<any>, Defaults][] = [
  ['Card', Card, { seconds: 4, lines: [{ text: 'A card' }] }],
  ['Focus', Focus, { seconds: 4, video: '', fit: { x: 0, y: 0, w: 1920, h: 1080 }, samples: [] }],
  ['Picture', Picture, { seconds: 4, image: '' }],
  ['Doodle', Doodle, { seconds: 4, pop: { image: '', at: 0.3, hold: 2.5, x: 0.5, y: 0.5, h: 0.5, tilt: -3 } }],
  ['Lines', Lines, { seconds: 5, lines: [{ text: 'A line' }, { text: 'Another line' }] }],
  ['Quote', Quote, { seconds: 5, text: 'A quote', who: 'Someone', source: 'a log' }],
  ['Deck', Deck, { seconds: 6, cards: [{ title: 'First' }, { title: 'Second' }] }],
  ['KitPreview', KitPreview, { seconds: 12 }],
  ['StandIn', StandIn, { seconds: 6, panes: 4, captions: ['One', 'Two', 'Three', 'Four'], forWhat: 'the four-pane layout' }],
  ['Notes', Notes,{ seconds: 5, pages: [{ lines: ['A line of text'] }] }],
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
          const v = (props.format as Format | undefined) ?? STUDIO;
          return { width: v.width, height: v.height, fps: v.fps, durationInFrames: Math.max(1, Math.round((props.seconds as number) * v.fps)) };
        }}
      />
    ))}
  </>
);
