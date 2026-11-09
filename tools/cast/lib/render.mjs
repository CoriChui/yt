// The agg arguments for a cast render, from config.cast: the terminal's theme (background, foreground,
// palette 0 to 15) and font, so a rendered cast looks like the recording window. The font size is in
// pixels: 38 px is 19 pt on a 2x screen. STIX Two Math after the terminal font draws the agent UI's
// status glyphs as text, not emoji.
import { homedir } from 'node:os';

export function aggArgs(cast, { speed = 1, input, output, home = homedir() }) {
  const dirs = (cast.fontDirs ?? []).map((d) => d.replace(/^~(?=\/|$)/, home));
  return [
    '--font-family', cast.fonts, ...dirs.flatMap((d) => ['--font-dir', d]), '--font-size', String(cast.fontSize),
    '--theme', cast.theme, '--fps-cap', String(cast.fps), '--idle-time-limit', '86400', '--speed', String(speed),
    input, output,
  ];
}
