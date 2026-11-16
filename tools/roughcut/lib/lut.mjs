// The terminal-neutral LUT of the 06 Test run look (ep1's make-lut.py, ported): terminal recordings show navy-tinted dark
// greys (like #1e1e2e) where the 06 stage is neutral (about #1a1a1a). The LUT moves only near-neutral darks with a small
// blue cast; saturated blues, greens, reds and every brighter colour stay as they are. Opt in with
// resolve.lut.terminals: yt cut install-resolve writes the .cube into Resolve's LUT folder, and the import sets it on the
// clips that play a recording the cut list names in `terminals` (workspace/features/06-devices/spec.md, D8).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The LUT as Resolve names it: its path inside Resolve's LUT folder. */
export const LUT_NAME = 'yt/06-neutral-terminals.cube';
/** Grid points per side. */
export const LUT_SIZE = 33;

const clip = (v) => Math.min(1, Math.max(0, v));

/** One colour through the LUT: [r, g, b] in 0 to 255, out the same way (not rounded). */
export function mapRgb([R, G, B]) {
  const excess = B - (R + G) / 2;
  const L = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const wEx = excess > 0 ? clip((32 - excess) / 12) : 0; // a small blue cast only, not a real blue
  const wRg = clip((Math.min(R, G) - 6) / 8); // a grey, not a pure blue
  const wL = clip((95 - L) / 25); // darks only
  const w = wEx * wRg * wL;
  const nb = B - excess * w;
  const k = 1 - (4 / 30) * w * clip((60 - L) / 30); // #1e1e2e lands near #1a1a1a
  return [R * k, G * k, nb * k];
}

/** The .cube text: a title, the size, then one row a grid point, red changing fastest, then green, then blue. */
export function neutralTerminalsCube(n = LUT_SIZE) {
  const rows = ['TITLE "06 neutral terminals"', `LUT_3D_SIZE ${n}`];
  const at = (i) => (i / (n - 1)) * 255;
  for (let b = 0; b < n; b++) {
    for (let g = 0; g < n; g++) {
      for (let r = 0; r < n; r++) rows.push(mapRgb([at(r), at(g), at(b)]).map((v) => (v / 255).toFixed(6)).join(' '));
    }
  }
  return `${rows.join('\n')}\n`;
}

/** Resolve's LUT folder: the App Store build reads its own container, the download from Blackmagic Application Support. */
export function resolveLutDirs(home = os.homedir()) {
  return {
    appStore: path.join(home, 'Library/Containers/com.blackmagic-design.DaVinciResolveLite/Data/Library/Application Support/LUT'),
    download: path.join(home, 'Library/Application Support/Blackmagic Design/DaVinci Resolve/LUT'),
  };
}

/**
 * Writes the LUT as LUT_NAME into the LUT folder of the Resolve build (`appStore` true for the App Store build). A file already
 * there that differs (the owner changed it) is kept as it is. Returns { file, kept }.
 */
export function installLut({ home = os.homedir(), appStore = false } = {}) {
  const dirs = resolveLutDirs(home);
  const file = path.join(appStore ? dirs.appStore : dirs.download, LUT_NAME);
  const cube = neutralTerminalsCube();
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') !== cube) return { file, kept: true };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, cube);
  return { file, kept: false };
}

/** The file names the terminal beats of a built cut play (after retimes, focus renders and silent copies), each once. */
export function lutFilesOf(cut) {
  return [...new Set(cut.beats.filter((b) => b.kind === 'clip' && b.terminal).map((b) => path.basename(cut.media[b.src])))];
}
