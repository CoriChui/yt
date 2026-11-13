// The music volume probe: does this Resolve read volume keyframes from our FCPXML, and in which value form?
// A 40 s test timeline holds two tone clips on lane -1, written by the same FCPXML code as the real music clips
// (buildFcpxml's extras.music). Each clip's level steps 0, -20, 0, -40 dB by keyframes, with a 2 s fade in and out;
// the first clip writes its values in dB ("-20dB"), the second as linear gain factors ("0.1"). The owner imports it
// by hand into a throwaway project, Resolve renders its sound, and the levels measured in four windows per clip say
// which form Resolve reads, if any. Until a probe passes, music goes to Resolve as pre-ducked files.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { readCut } from './cut.mjs';
import { buildFcpxml, frames } from './fcpxml.mjs';
import { keyframeValue } from './music.mjs';

export { keyframeValue };

export const PROBE = {
  project: 'yt music probe',
  timelineName: 'yt music probe',
  fps: 60,
  // each clip is clipSec long and starts inSec into the tone, so keyframe times are in a clip time that does not start at 0
  clipSec: 20,
  inSec: 10,
  toneSec: 50,
  floorDb: -60,
  fadeSec: 2,
  // a step is a straight ramp this short (three frames at 60 fps)
  stepSec: 0.05,
  steps: [
    { from: 2, to: 5, db: 0 },
    { from: 5, to: 10, db: -20 },
    { from: 10, to: 15, db: 0 },
    { from: 15, to: 18, db: -40 },
  ],
  // windows stay this far inside each step; a step passes within toleranceDb
  marginSec: 0.5,
  toleranceDb: 1,
  // the steps are judged against step 1; a steady offset larger than this is not a level setting
  maxOffsetDb: 10,
  // the middle of the fade in: -30 dB when Resolve ramps straight in dB, as the preview does
  ramp: { at: 1, halfSec: 0.1 },
  forms: ['db', 'linear'],
  renderName: 'probe-render',
};

/** Where the probe's files live: a folder under the output base (inside ~/Movies, which every Resolve build can read). */
export function probePaths(config) {
  const base = config.paths.outputBase;
  const dir = path.join(base, 'probe-music');
  return {
    dir,
    tone: path.join(dir, 'tone.wav'),
    fcpxml: path.join(dir, 'probe.fcpxml'),
    report: path.join(dir, 'report.txt'),
    info: path.join(dir, 'probe.json'),
    result: path.join(dir, 'result.json'),
    render: path.join(dir, 'render', `${PROBE.renderName}.wav`),
    taskFile: path.join(base, 'next-probe-music.lua'),
  };
}

/** One clip's curve, in seconds from the clip's start: fade in, the four steps, fade out. */
export function probePoints() {
  const { steps, fadeSec, stepSec, clipSec, floorDb } = PROBE;
  const pts = [{ t: 0, db: floorDb }, { t: fadeSec, db: steps[0].db }];
  for (let i = 1; i < steps.length; i++) {
    pts.push({ t: steps[i].from, db: steps[i - 1].db }, { t: Math.round((steps[i].from + stepSec) * 1e6) / 1e6, db: steps[i].db });
  }
  pts.push({ t: steps[steps.length - 1].to, db: steps[steps.length - 1].db }, { t: clipSec, db: floorDb });
  return pts;
}

/** The probe timeline: one 40 s gap with the two tone clips connected on lane -1, through the real music clip writer. */
export function probeFcpxml({ toneFile, fps = PROBE.fps }) {
  const cut = readCut(
    { name: PROBE.timelineName, media: {}, beats: [{ label: 'Music probe', placeholder: 2 * PROBE.clipSec }] },
    { config: { timeline: { fps, width: 1920, height: 1080 } } },
  );
  const inFrame = frames(PROBE.inSec, fps);
  const durFrames = frames(PROBE.clipSec, fps);
  const music = PROBE.forms.map((form, k) => ({
    file: toneFile,
    startFrame: k * durFrames,
    durFrames,
    inFrame,
    fileFrames: frames(PROBE.toneSec, fps),
    name: `Probe ${form === 'db' ? 'dB' : 'linear'}`,
    lane: -1,
    points: probePoints().map((p) => ({ frame: inFrame + Math.round(p.t * fps), value: keyframeValue(p.db, form) })),
  }));
  return buildFcpxml(cut, {}, null, null, null, { music }).xml;
}

/** The windows to measure on the render's timeline: four per clip, in form order. */
export function probeWindows() {
  const out = [];
  PROBE.forms.forEach((form, k) => {
    PROBE.steps.forEach((s, i) => {
      out.push({ form, step: i + 1, from: s.from + PROBE.marginSec + k * PROBE.clipSec, to: s.to - PROBE.marginSec + k * PROBE.clipSec, expectDb: s.db });
    });
  });
  return out;
}

/** Mean level (dBFS) of a file between two seconds; -999 for silence. */
export function rmsBetween(file, from, to) {
  const r = spawnSync('ffmpeg', ['-v', 'info', '-nostats', '-ss', String(from), '-t', String(to - from), '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  if (r.error) throw new Error(`ffmpeg not found (brew install ffmpeg): ${r.error.message}`);
  const m = /mean_volume: (-?[\d.]+|-inf) dB/.exec(r.stderr || '');
  return m && m[1] !== '-inf' ? Number(m[1]) : -999;
}

/**
 * The levels of a probe render against the tone's own level refDb: { db: [4 steps], linear: [4 steps], ramp: { db, linear } },
 * each in dB relative to the tone (0 is the tone as it is).
 */
export function measureProbe(wav, refDb) {
  const levels = { db: [], linear: [], ramp: {} };
  for (const w of probeWindows()) levels[w.form].push(rmsBetween(wav, w.from, w.to) - refDb);
  PROBE.forms.forEach((form, k) => {
    const at = PROBE.ramp.at + k * PROBE.clipSec;
    levels.ramp[form] = rmsBetween(wav, at - PROBE.ramp.halfSec, at + PROBE.ramp.halfSec) - refDb;
  });
  return levels;
}

const shown = (db) => (Number.isFinite(db) && db > -150 ? `${Number(db.toFixed(1))} dB` : 'silence');

/**
 * Judge the measured levels. Each clip's steps are judged against its own step 1, so a steady level difference between
 * the tone file and Resolve's render (pan law, a track or master level) does not fail the probe; that offset is reported,
 * and step 1 fails only when it is more than maxOffsetDb, which no level setting explains. A form passes when every step
 * is right within toleranceDb; dB wins when both pass. The fade's middle is judged against the same offset.
 * Returns { pass, usable, valueForm ('db', 'linear' or null), offsetDb, steps: [{ step, expectDb, gotDb, ok }] of that
 * form (the dB clip's when none passes), byForm: { db, linear } (each { offsetDb, steps }), ramp: { expectDb, gotDb,
 * linearInDb } or null, problems: one line per failed step when nothing passed }. usable is the build's switch: the steps
 * pass and the fade is straight in dB, as the preview plays it.
 */
export function judgeProbe(levels) {
  const check = (form) => {
    const raw = levels?.[form] ?? [];
    const offset = Number.isFinite(raw[0]) ? raw[0] - PROBE.steps[0].db : null;
    const steps = PROBE.steps.map((s, i) => {
      if (i === 0) return { step: 1, expectDb: s.db, gotDb: offset === null ? null : s.db, ok: offset !== null && Math.abs(offset) <= PROBE.maxOffsetDb };
      const got = Number.isFinite(raw[i]) && offset !== null ? raw[i] - offset : null;
      return { step: i + 1, expectDb: s.db, gotDb: got === null ? null : Number(got.toFixed(2)), ok: got !== null && Math.abs(got - s.db) <= PROBE.toleranceDb };
    });
    return { offsetDb: offset === null ? null : Number(offset.toFixed(2)), steps };
  };
  const byForm = Object.fromEntries(PROBE.forms.map((f) => [f, check(f)]));
  const valueForm = PROBE.forms.find((f) => byForm[f].steps.every((s) => s.ok)) ?? null;
  const pass = valueForm !== null;
  const name = (f) => (f === 'db' ? 'dB' : 'linear');
  const offText = (o) => (o === null || o < -150 ? 'silence' : `the tone is ${Math.abs(o)} dB off, more than ${PROBE.maxOffsetDb} dB, which no level setting explains`);
  const problems = pass
    ? []
    : PROBE.forms.flatMap((f) =>
        byForm[f].steps
          .filter((s) => !s.ok)
          .map((s) => (s.step === 1 ? `${name(f)} clip, step 1 (${s.expectDb} dB): ${offText(byForm[f].offsetDb)}` : `${name(f)} clip, step ${s.step} (${s.expectDb} dB): got ${shown(s.gotDb)} against step 1`)),
      );
  const chosen = byForm[valueForm ?? 'db'];
  const r = levels?.ramp?.[valueForm ?? 'db'];
  const expectDb = PROBE.floorDb / 2;
  const rel = Number.isFinite(r) && chosen.offsetDb !== null ? r - chosen.offsetDb : null;
  const ramp = rel !== null ? { expectDb, gotDb: Number(rel.toFixed(2)), linearInDb: Math.abs(rel - expectDb) <= 3 } : null;
  return { pass, usable: pass && ramp?.linearInDb === true, valueForm, offsetDb: chosen.offsetDb, steps: chosen.steps, byForm, ramp, problems };
}
