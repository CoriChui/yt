// One frame per beat for the storyboard. It never renders: footage beats take a frame from the source at
// the middle of their span, a push-in beat takes the middle of its focus render, a graphic uses its motion
// still, and a placeholder is a card with its text. A push-in or graphic with no render yet falls back to
// its source frame, marked, so the storyboard works on a half-built cut.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

import { focusDir, pickFocus } from '../../roughcut/focus.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';

/**
 * cut: the raw cut list. shots: the motion list's shots ({ name, beat }). Returns per beat
 * { beat, kind: 'footage' | 'focus' | 'motion' | 'placeholder' | 'missing', file?, source?, t?, card?, note? }.
 */
export function planFrames(cut, { config, shots = [] }) {
  if (!Array.isArray(cut.beats) || !cut.beats.length) throw new Error('the cut list has no beats');
  const read = readCut(cut, { config });
  const motionDir = join(config.paths.output, 'motion');
  return read.beats.map((b, i) => {
    const raw = cut.beats[i];
    const n = i + 1;
    if (b.kind === 'placeholder') return { beat: n, kind: 'placeholder', card: raw.note || raw.label || 'placeholder' };
    const source = read.media[b.src];
    const footage = (note) => {
      if (!source || !existsSync(source)) return { beat: n, kind: 'missing', note: `${source ? basename(source) : `media ${b.src}`} is missing` };
      const t = b.inSec + (typeof raw.at === 'number' ? raw.at : b.durSec / 2);
      return { beat: n, kind: 'footage', source, t, ...(note ? { note } : {}) };
    };
    const shot = shots.find((s) => s.beat === n);
    if (shot || raw.type === 'graphic') {
      const png = shot && join(motionDir, `${shot.name}.draft.png`);
      const mp4 = shot && join(motionDir, `${shot.name}.draft.mp4`);
      if (png && existsSync(png)) return { beat: n, kind: 'motion', file: png };
      if (mp4 && existsSync(mp4)) return { beat: n, kind: 'motion', source: mp4, t: b.durSec / (b.speed ?? 1) / 2 };
      return footage('no render yet: the source frame stands in');
    }
    if (raw.fx) {
      const pick = pickFocus(focusDir(config), b);
      if (pick?.file && existsSync(pick.file)) return { beat: n, kind: 'focus', source: pick.file, t: b.durSec / (b.speed ?? 1) / 2 };
      return footage('no push-in render yet: the source frame stands in');
    }
    return footage();
  });
}

const keyOf = (source, t) => {
  const st = statSync(source);
  return crypto.createHash('sha1').update(JSON.stringify([source, st.size, st.mtimeMs, t])).digest('hex').slice(0, 16);
};

/**
 * Takes the frames the plan needs into dir (JPG, cached by source path, size, mtime and time). Returns the
 * plan entries with `image`: a file path, or null for a card or a missing source.
 */
export function extractFrames(plan, { dir, width = 640, run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' }) }) {
  mkdirSync(dir, { recursive: true });
  return plan.map((p) => {
    if (p.file) return { ...p, image: p.file };
    if (!p.source) return { ...p, image: null };
    const out = join(dir, `${keyOf(p.source, p.t)}.jpg`);
    if (!existsSync(out)) {
      const r = run('ffmpeg', ['-v', 'error', '-y', '-ss', String(p.t), '-i', p.source, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '4', out]);
      if (r.status !== 0 || !existsSync(out)) return { ...p, image: null, note: `${p.note ? `${p.note}; ` : ''}could not take a frame at ${p.t.toFixed(1)} s` };
    }
    return { ...p, image: out };
  });
}
