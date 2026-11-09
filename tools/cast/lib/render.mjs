// The agg arguments for a cast render, from config.cast: the terminal's theme (background, foreground,
// palette 0 to 15) and font, so a rendered cast looks like the recording window. The font size is in
// pixels: 38 px is 19 pt on a 2x screen. STIX Two Math after the terminal font draws the agent UI's
// status glyphs as text, not emoji.
import { homedir } from 'node:os';

const clock = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/**
 * Whether to render. A whole long cast takes agg many minutes and gigabytes (a 40-minute session took
 * about 20 minutes at 4.5 cores), and the edit needs a stretch of it, so a cast longer than maxSec
 * needs --from/--to, or --all to render it whole anyway.
 */
export function renderPlan(lengthSec, { from, to, all } = {}, maxSec = 600) {
  if (all || from !== undefined || to !== undefined || lengthSec <= maxSec) return { ok: true };
  return { ok: false, error: `the cast is ${clock(lengthSec)} long; render a stretch with --from and --to, or the whole cast with --all` };
}

export function aggArgs(cast, { speed = 1, input, output, home = homedir() }) {
  const dirs = (cast.fontDirs ?? []).map((d) => d.replace(/^~(?=\/|$)/, home));
  return [
    '--font-family', cast.fonts, ...dirs.flatMap((d) => ['--font-dir', d]), '--font-size', String(cast.fontSize),
    '--theme', cast.theme, '--fps-cap', String(cast.fps), '--idle-time-limit', '86400', '--speed', String(speed),
    input, output,
  ];
}
