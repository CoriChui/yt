// The look of every scene comes in as the `theme` prop, written by the renderer from config
// ("look.motion"), so one colour map serves the whole video and a change to it re-renders.
// The fallback here is deliberately plain: it only shows in the studio, before a theme is given.

export type Theme = {
  colors: { bg: string; panel: string; line: string; ink: string; dim: string; match: string; fail: string; accent: string };
  highlight: { fail: string; point: string; pass: string; quote: string; number: string };
  stage: string;
  /** the one backdrop of every shot (config look.motion.backdrop); see backdrop.mjs. Left out, the neutral default is used. */
  backdrop?: Record<string, unknown>;
  font: string;
  mono: string;
  /** a hand-written face for doodles and loops (same idea as look.sketch.font) */
  hand: string;
  /** sheets of paper (the Notes scene): the sheet, its text, its head line and rules, same names as look.sketch */
  paper: { sheet: string; ink: string; graphite: string; rule: string };
};

const PLAIN: Theme = {
  colors: { bg: '#000000', panel: '#111111', line: '#333333', ink: '#ffffff', dim: '#888888', match: '#00cc66', fail: '#ff3333', accent: '#3399ff' },
  highlight: { fail: '#ff3333', point: '#ffcc00', pass: '#00cc66', quote: '#ffcc00', number: '#ffcc00' },
  stage: '#000000',
  font: 'Helvetica, Arial, sans-serif',
  mono: 'Menlo, monospace',
  hand: '"Bradley Hand", "Comic Sans MS", cursive',
  paper: { sheet: '#f4f0e6', ink: '#1d1c1a', graphite: '#8a857a', rule: '#ddd6c6' },
};

export const useTheme = (theme?: Partial<Theme>): Theme => ({
  ...PLAIN,
  ...(theme ?? {}),
  colors: { ...PLAIN.colors, ...(theme?.colors ?? {}) },
  highlight: { ...PLAIN.highlight, ...(theme?.highlight ?? {}) },
  paper: { ...PLAIN.paper, ...(theme?.paper ?? {}) },
});

/**
 * Seconds between lines that have no time of their own (Card, Lines, Deck): a fallback for the voice's word times. The moves themselves
 * take their durations and curves from the kit's token table (kit/tokens.mjs), not from here.
 */
export const TIMING = { step: 0.8 };

/** The frame a scene is rendered at (the format prop); the renderer passes the cut list's (or config's). */
export type Format = { width: number; height: number; fps: number };
