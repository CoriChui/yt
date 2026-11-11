// Screen or pixel-art sources. The cut list's "screens" table says, per source in "media", what the picture of the recording is:
//   "screens": { "A": { "crop": [x, y, w, h], "sharp": true } }
// crop: the picture's rectangle in source pixels (the window margin, a title bar or a bar around it is cut away before anything else
// sees the clip). sharp: scale it nearest-neighbour so pixels stay square and crisp (pixel art, a low-resolution screen). A beat on such a source
// is a focus shot: the picture sits alone on the one backdrop at the shot height (config look.motion.backdrop), with no box behind it.

const isInt = (v) => Number.isInteger(v);

/** Checks the screens table; returns { source: { crop: [x, y, w, h] | null, sharp: boolean } } and pushes problems. */
export function readScreens(table, media, problems) {
  if (table === undefined) return {};
  if (!table || typeof table !== 'object' || Array.isArray(table)) {
    problems.push('screens must be an object: { "A": { "crop": [x, y, w, h], "sharp": true } }');
    return {};
  }
  const out = {};
  for (const [k, v] of Object.entries(table)) {
    const where = `screens "${k}"`;
    const n = problems.length;
    if (!(k in media)) problems.push(`${where} is not in media`);
    if (!v || typeof v !== 'object' || Array.isArray(v)) {
      problems.push(`${where} must be an object with crop and/or sharp`);
      continue;
    }
    let crop = null;
    if (v.crop !== undefined) {
      const c = v.crop;
      if (!Array.isArray(c) || c.length !== 4 || !c.every(isInt) || c[0] < 0 || c[1] < 0 || c[2] < 16 || c[3] < 16) problems.push(`${where}: crop must be [x, y, w, h], whole source pixels, w and h at least 16`);
      else if (c[2] % 2 || c[3] % 2) problems.push(`${where}: crop width and height must be even numbers (the video format needs it)`);
      else crop = c;
    }
    if (v.sharp !== undefined && typeof v.sharp !== 'boolean') problems.push(`${where}: sharp must be true or false`);
    if (problems.length === n) out[k] = { crop, sharp: v.sharp === true };
  }
  return out;
}

/** The ffmpeg video filter that crops to the picture, or null. */
export const cropFilter = (crop) => (crop ? `crop=${crop[2]}:${crop[3]}:${crop[0]}:${crop[1]}` : null);

/** The part of a clip's stamp that a crop adds: a new crop cuts the clip again. Empty without a crop, so old stamps (and the caches built on them) stay. */
export const cropStamp = (crop) => (crop ? `|crop${crop.join(',')}` : '');
