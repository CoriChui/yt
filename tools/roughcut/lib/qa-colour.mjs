// colour-mix: every picture of one preview carries the same colour tags (yuv420p, tv range, bt709).
// Owner, 2026-12-14, C300: designed shots "look brighter and more saturated" than raw game footage (beat 75 at
// 4:06.9 against beat 76 at 4:10.0, the same scene). Cause, measured: raw footage is yuvj420p, full range, tagged bt470bg
// (the recorder writes 601), a designed render is yuv420p, tv range, bt709. A browser decodes the bt470bg file about 4 levels
// lower in green and blue than ffmpeg does (grass 165.1/151.2/85.5 against 164.8/154.9/90.1), a bt709 file the same as
// ffmpeg, so the two kinds of shot never match in a player. The preview parts must all be one kind.
import { spawnSync } from 'node:child_process';

/** The tags every preview part is written with, and the filter that converts footage to them. */
export const PREVIEW_COLOUR = { pix_fmt: 'yuv420p', color_range: 'tv', color_space: 'bt709', color_transfer: 'bt709', color_primaries: 'bt709' };
export const COLOUR_FILTER = 'scale=out_color_matrix=bt709:out_range=tv:flags=lanczos,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv';
export const COLOUR_ENC = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];

const keyOf = (t) => `${t.pix_fmt}/${t.color_range}/${t.color_space}`;
export const isPreviewColour = (t) => t.pix_fmt === PREVIEW_COLOUR.pix_fmt && t.color_range === PREVIEW_COLOUR.color_range && t.color_space === PREVIEW_COLOUR.color_space;

/** parts: [{ file, n?, pix_fmt, color_range, color_space }]. Returns [{ beat, rule, severity, evidence }]: one error per part off the preview colour. */
export function checkColourMix(parts) {
  const off = parts.filter((p) => !isPreviewColour(p));
  if (!off.length) return [];
  const kinds = [...new Set(off.map(keyOf))].join(', ');
  return off.map((p) => ({ beat: p.n, rule: 'colour-mix', severity: 'error',
    evidence: `${p.n ? `beat ${p.n}` : p.file} is ${keyOf(p)}, not ${keyOf(PREVIEW_COLOUR)}: a player shows it with other levels and colours than the designed shots next to it (${kinds}). Convert footage with COLOUR_FILTER when the part is made.` }));
}

export function probeTags(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=pix_fmt,color_range,color_space', '-of', 'json', file], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  const s = JSON.parse(r.stdout || '{}').streams?.[0];
  return s ? { file, pix_fmt: s.pix_fmt, color_range: s.color_range, color_space: s.color_space } : null;
}

/** The part files a preview was joined from, in beat order (parts/concat.txt), or [] when there is no list. */
export function previewPartFiles(listTxt, fs) {
  if (!fs.existsSync(listTxt)) return [];
  return fs.readFileSync(listTxt, 'utf8').split('\n').map((l) => /^file '(.*)'$/.exec(l)?.[1]?.replace(/'\\''/g, "'")).filter(Boolean);
}

// preview-unfocused: a preview whose footage beats with an fx crop played the raw recording, so its sidebar shows.
// The preview's stamp lists those beats (yt cut preview, without --focus or with a focus render missing). The owner never sees one.
/** stamp: the preview's stamp; beats: [{ n, kind, fx }]. Returns one error per beat that played raw, or one for a stamp that cannot say. */
export function checkPreviewFocus(stamp, beats) {
  const withFx = beats.filter((b) => b.kind === 'clip' && b.fx);
  if (!withFx.length) return [];
  const fix = 'build it with yt cut preview --focus after yt cut focus --render (yt build does both)';
  if (!Array.isArray(stamp?.unfocused)) return [{ beat: withFx[0].n, rule: 'preview-unfocused', severity: 'error', evidence: `the preview's stamp does not say whether its ${withFx.length} cropped footage beats played their focus render, so the recording's sidebar may show; ${fix}` }];
  const known = new Set(withFx.map((b) => b.n));
  return stamp.unfocused.filter((n) => known.has(n)).map((n) => ({ beat: n, rule: 'preview-unfocused', severity: 'error', evidence: `beat ${n} has an fx crop but the preview plays the raw recording, so its sidebar shows; ${fix}` }));
}
