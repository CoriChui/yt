// Sound cues must land on something you can see: each cue in the cut list's sfx list sits 0 to 100 ms after a visual change at its spot,
// and a swish (a whoosh) may start up to 150 ms before a fast move. A cue with no change at its spot is "off": it plays under nothing.
// The picture is read from the preview around each cue (gray frames, 30 a second); a frame "changes" when enough pixels moved by enough
// since the frame before it. Grain stays under both limits. Every number is in config qa.sound, with its reason in qa.sound.why.
import { toPreviewTime } from '../../audio/lib/sfx.mjs';
import { DEFAULT_QA } from './qa-config.mjs';
import { ffmpeg } from './ffpool.mjs';

/** Number of pixels that moved by at least `step` between two gray frames. */
export function movedPixels(a, b, step = DEFAULT_QA.sound.pixelStep) {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) >= step) n++;
  return n;
}

/**
 * The cue's verdict from the change counts of consecutive frames. counts: frame i is shown at `t0 + i / fps` (the count says how many
 * pixels moved since frame i - 1). Returns { ok, lag, near }: lag is the cue time minus the first change that fits (0 to maxLagSec after
 * it; a swish also up to swishLeadSec before it), near is the closest change otherwise (seconds, cue minus change).
 */
export function judgeCue({ t, t0, counts, swish = false, cfg = DEFAULT_QA.sound }) {
  const tol = 0.6 / cfg.fps; // a frame's worth of rounding on the cue time and the frame time
  let near = null;
  let best = null;
  for (let i = 1; i < counts.length; i++) {
    if (counts[i] < cfg.minPixels) continue;
    const lag = t - (t0 + i / cfg.fps);
    if (near === null || Math.abs(lag) < Math.abs(near)) near = lag;
    const fits = lag >= -tol - (swish ? cfg.swishLeadSec : 0) && lag <= cfg.maxLagSec + tol;
    if (fits && (best === null || Math.abs(lag - cfg.maxLagSec / 2) < Math.abs(best - cfg.maxLagSec / 2))) best = lag;
  }
  return { ok: best !== null, lag: best, near };
}

/**
 * The cut list's cues on the preview: [{ n (beat), label, file, startSec (preview time), swish }]. sfx: the cut's sfx list (`at` is a
 * timeline time); beats: layout() beats (start: preview time, tlStart: timeline time, end).
 */
export function cuesOnPreview(sfx, beats, cfg = DEFAULT_QA.sound) {
  const swishRe = new RegExp(cfg.swishPattern, 'i');
  const out = [];
  for (const c of sfx ?? []) {
    const startSec = toPreviewTime(c.at, beats.map((b) => b.tlStart ?? b.start), beats.map((b) => b.start));
    const b = [...beats].reverse().find((x) => x.start <= startSec + 1e-9);
    if (!b || startSec >= beats[beats.length - 1].end) continue;
    out.push({ n: b.n, label: b.label, file: c.file, startSec, swish: swishRe.test(c.file) });
  }
  return out;
}

/** Reads the picture around each cue and judges it. Returns [{ ...cue, ok, lag, near }]. */
export async function soundRows(video, cues, cfg = DEFAULT_QA.sound) {
  const { fps, w, h } = cfg;
  return Promise.all(
    cues.map(async (c) => {
      const t0 = Math.max(0, c.startSec - cfg.beforeSec);
      const r = await ffmpeg(['-v', 'error', '-ss', t0.toFixed(3), '-i', video, '-t', (cfg.beforeSec + cfg.afterSec + 0.05).toFixed(3), '-vf', `fps=${fps},scale=${w}:${h}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: w * h * 60 });
      if (r.status !== 0 || r.stdout.length < w * h * 2) return { ...c, ok: true, skipped: true };
      const n = Math.floor(r.stdout.length / (w * h));
      const frames = Array.from({ length: n }, (_, i) => r.stdout.subarray(i * w * h, (i + 1) * w * h));
      const counts = frames.map((f, i) => (i ? movedPixels(frames[i - 1], f, cfg.pixelStep) : 0));
      return { ...c, ...judgeCue({ t: c.startSec, t0, counts, swish: c.swish, cfg }) };
    }),
  );
}

export function checkSound(rows, cfg = DEFAULT_QA.sound, severity = 'warn') {
  const flags = [];
  for (const r of rows) {
    if (r.ok) continue;
    const near = r.near === null ? `no change in the picture within ${cfg.beforeSec} s before to ${cfg.afterSec} s after` : `the nearest change is ${Math.abs(Math.round(r.near * 1000))} ms ${r.near >= 0 ? 'before' : 'after'} the cue`;
    flags.push({ beat: r.n, rule: 'sound-off', severity, t: r.startSec, evidence: `the ${r.file} cue at ${r.startSec.toFixed(2)} s plays under no visual change (a cue lands 0 to ${Math.round(cfg.maxLagSec * 1000)} ms after one${r.swish ? `, a swish up to ${Math.round(cfg.swishLeadSec * 1000)} ms before` : ''}): ${near}` });
  }
  return flags;
}
