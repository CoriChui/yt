// KitPreview: every kit piece in one 12 second composition, for a look at the kit and a still per piece. Not a scene a video uses.
// 0 to 3.5 s: words with letters, tiles on a chain, wires with dots, a big card. 3.5 to 6: a crowd that fills in one second.
// 6 to 9: a text hold with dim-and-mark. 9 to 12: a push, an iris from a point and a carried card.
// The theme here is plain greys with one accent on purpose: the kit takes its colours from the theme, never from itself.
import React from 'react';

import { useT } from '../common';
import { Theme, useTheme } from '../theme';
import { Carry, Enter, EASE, Iris, Mark, Push, Stage, Surface, Wire, Words, bump, chain, crowd, curve, dimLevel, line, markK, mv, onVoice, ramp } from './index';

export const NEUTRAL: Partial<Theme> = {
  colors: { bg: '#17181b', panel: '#202226', line: '#33363c', ink: '#eceae6', dim: '#8d9097', match: '#5cc489', fail: '#e2674f', accent: '#6aa6ff' },
  stage: '#0f1012',
};

const Box: React.FC<{ theme: Theme; x: number; y: number; w: number; h: number; level?: 1 | 2 | 3; label?: string; size?: number; accent?: string; pulse?: number; lift?: number }> = ({ theme, x, y, w, h, level = 2, label, size = 40, accent, pulse, lift }) => (
  <Surface theme={theme} x={x} y={y} w={w} h={h} level={level} accent={accent} pulse={pulse} lift={lift} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: theme.colors.ink, fontSize: size, fontWeight: 600 }}>
    {label}
  </Surface>
);

const SceneA: React.FC<{ t: number; theme: Theme }> = ({ t, theme }) => {
  const tiles = chain([0.4, 0.4, 0.4], 0.8, 0.5);
  const xs = [140, 720, 1300];
  const wires = [0, 1].map((i) => tiles[i + 1] + 0.2);
  return (
    <>
      <div style={{ position: 'absolute', left: 140, top: 70, color: theme.colors.ink, fontSize: 88, fontWeight: 700 }}>
        <Words t={t} at={0.1} text="Kit preview" letters />
      </div>
      {xs.map((x, i) => (
        <Enter key={i} t={t} at={tiles[i]} kind="tile" dy={40}>
          <Box theme={theme} x={x} y={270} w={480} h={240} label={['one', 'two', 'three'][i]} accent={i === 2 ? theme.colors.accent : undefined} pulse={bump(t, tiles[i] + 0.2, 0.5)} />
        </Enter>
      ))}
      <Wire t={t} at={wires[0]} path={line([620, 390], [720, 390])} color={theme.colors.dim} dots={1} period={0.9} dotColor={theme.colors.accent} />
      <Wire t={t} at={wires[1]} path={curve([1200, 390], [1250, 330], [1300, 390])} color={theme.colors.dim} dots={1} period={0.9} dotColor={theme.colors.accent} />
      <Enter t={t} at={1.5} kind="big" dy={60} scale={1.07}>
        <Box theme={theme} x={140} y={600} w={1640} h={360} level={3} label="a big card arrives from the camera" size={56} />
      </Enter>
    </>
  );
};

const COLS = 12;
const ROWS = 7;
const SceneB: React.FC<{ t: number; theme: Theme }> = ({ t, theme }) => {
  const n = COLS * ROWS;
  const lit = Math.floor(n * mv(t, 1.0, 1.3, 'linear'));
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const d = crowd(i, n, 1);
        const k = ramp(t, d, d + 0.14);
        const c = i % COLS;
        const r = Math.floor(i / COLS);
        const on = i < lit;
        return (
          <div key={i} style={{ position: 'absolute', left: 120 + c * 140, top: 90 + r * 118, width: 120, height: 98, opacity: k, transform: `scale(${0.85 + 0.15 * EASE.out(k)})` }}>
            <Surface theme={theme} x={0} y={0} w={120} h={98} level={on ? 3 : 1} radius={14} lift={0.4} accent={on ? theme.colors.match : undefined} />
          </div>
        );
      })}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 60, textAlign: 'center', color: theme.colors.ink, fontSize: 120, fontWeight: 700 }}>{lit}</div>
    </>
  );
};

const LINES = ['The first line is dimmed when the next one lights', 'A second line takes the mark and holds', 'The last line lands and the others rest'];
const SceneC: React.FC<{ t: number; theme: Theme }> = ({ t, theme }) => {
  // the preview compresses the holds to show the move; a real text hold stays up for holdFor(words)
  const at = [0.3, 1.2, 2.1];
  const ks = at.map((a, i) => markK(t, a, undefined, 0.3) * (i === 2 ? 1 : 1 - ramp(t, at[i + 1] ?? 99, (at[i + 1] ?? 99) + 0.3)));
  const size = 64;
  return (
    <>
      {LINES.map((l, i) => {
        const others = Math.max(0, ...ks.filter((_, j) => j !== i));
        const y = 260 + i * 220;
        const w = l.length * size * 0.46;
        return (
          <div key={i} style={{ position: 'absolute', left: 160, top: y, width: 1600, height: 120, opacity: dimLevel(others, 0.3) }}>
            <Mark t={t} at={at[i]} out={at[i + 1]} x={-20} y={4} w={w + 40} h={size * 1.3} color="rgba(106,166,255,0.28)" />
            <div style={{ position: 'absolute', left: 0, top: 0, color: theme.colors.ink, fontSize: size, fontWeight: 600, whiteSpace: 'nowrap' }}>
              <Words t={t} times={l.split(' ').map((_, j) => onVoice(0.5 + i * 0.2 + j * 0.08, 0.15))} text={l} />
            </div>
          </div>
        );
      })}
    </>
  );
};

const Big: React.FC<{ theme: Theme; label: string; shade?: 1 | 2 | 3 }> = ({ theme, label, shade = 2 }) => (
  <>
    <Surface theme={theme} x={260} y={190} w={1400} h={700} level={shade} lift={0.7} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: theme.colors.ink, fontSize: 120, fontWeight: 700 }}>
      {label}
    </Surface>
  </>
);

const A_END = 3.5;
const B_END = 6;
const C_END = 9;

export const KitPreview: React.FC<{ seconds: number; theme?: Partial<Theme> }> = ({ theme }) => {
  const t = useT();
  const th = useTheme({ ...NEUTRAL, ...(theme ?? {}) });
  const local = (a: number) => t - a;
  const first = (
    <>
      {t < A_END ? <SceneA t={t} theme={th} /> : t < B_END ? <SceneB t={local(A_END)} theme={th} /> : <SceneC t={local(B_END)} theme={th} />}
    </>
  );
  const iris = (
    <Iris
      t={t}
      at={10.4}
      cx={1380}
      cy={420}
      from={<Big theme={th} label="Iris" />}
      to={
        <Carry
          t={t}
          at={11.2}
          a={{ x: 260, y: 190, w: 600, h: 300 }}
          b={{ x: 860, y: 460, w: 900, h: 480 }}
          shell={(r, kids) => (
            <Surface theme={th} x={r.x} y={r.y} w={r.w} h={r.h} level={3} lift={0.8} overflow="hidden">
              {kids}
            </Surface>
          )}
          A={<div style={{ padding: 40, color: th.colors.ink, fontSize: 64, fontWeight: 700 }}>Carry</div>}
          B={<div style={{ padding: 40, color: th.colors.ink, fontSize: 64, fontWeight: 700 }}>one card, two places</div>}
        />
      }
    />
  );
  return (
    <Stage theme={th} peak={false}>
      {t < C_END ? first : <Push t={t} at={C_END} from={<SceneC t={t - B_END} theme={th} />} to={iris} />}
    </Stage>
  );
};
