// yt cut probe-music                  writes the music volume probe and waits for the owner to run it in Resolve
// yt cut probe-music --measure [wav]  measures the probe's render (or a hand export) and says PASS or FAIL per step
//
// The probe answers one question once: does this Resolve read volume keyframes from our FCPXML, and in which value
// form? Until it passes, music cues go to Resolve as pre-ducked files (audio.music.resolveVolume "baked"). Nothing here
// drives Resolve: the probe waits in <outputBase>/next-probe-music.lua until the owner opens the project
// "yt music probe" and runs Workspace > Scripts > yt_import there. In any other project it stays waiting.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isRecording } from '../../hooks/lib/context.mjs';
import { RECORDING } from '../audio/sfx.mjs';
import { validateFcpxml } from './lib/fcpxml-validate.mjs';
import { PROBE, judgeProbe, measureProbe, probeFcpxml, rmsBetween } from './lib/probe-music.mjs';
import { luaValue } from './lib/resolve-task.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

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

const HAND_EXPORT = [
  'Export its sound by hand: in Resolve, open the timeline "yt music probe", go to the Deliver page, untick Export Video,',
  'set Format to Wave and Codec to Linear PCM, render the whole timeline, then run:',
  '  yt cut probe-music --measure <the exported wav>',
];

/** The steps for the owner, word for word. */
export function probeInstructions(p) {
  return [
    'This checks once whether your Resolve reads volume keyframes from our timeline files. Until it passes, music goes to Resolve as pre-ducked files.',
    `  1. In Resolve, open the Project Manager. Create an empty project named "${PROBE.project}" (only the first time) and open it.`,
    '  2. Workspace > Scripts > yt_import. It imports a 40 s test timeline with a tone and renders its sound to',
    `     ${p.render}`,
    `     Nothing else is touched. In any other project the probe keeps waiting and yt_import imports as usual.`,
    '  3. When the render is done, run: yt cut probe-music --measure',
    'If the render does not start (some Resolve versions cannot render from a script):',
    ...HAND_EXPORT.map((l) => `  ${l}`),
  ];
}

/**
 * Write the tone, the probe timeline and the waiting task. Refuses while OBS records. dtd: the FCPXML 1.9 DTD to check the
 * timeline against (null skips the check; the command always passes it). Clears an old report, so --measure never reads
 * last time's render. Returns the paths and the tone's own level (refDb).
 */
export function writeProbe({ config, root = null, dtd = null }) {
  if (isRecording(config, root)) throw new Error(RECORDING);
  const p = probePaths(config);
  fs.mkdirSync(path.dirname(p.render), { recursive: true });
  if (!fs.existsSync(p.tone)) {
    const part = `${p.tone}.part.wav`;
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=1000:sample_rate=48000:duration=${PROBE.toneSec}`, '-ac', '2', '-c:a', 'pcm_s24le', part], { encoding: 'utf8' });
    if (r.error || r.status !== 0) throw new Error(`ffmpeg could not make the probe tone: ${(r.stderr || String(r.error)).trim()}`);
    fs.renameSync(part, p.tone);
  }
  const refDb = rmsBetween(p.tone, 1, 3);
  fs.writeFileSync(p.fcpxml, probeFcpxml({ toneFile: p.tone, fps: PROBE.fps }));
  if (dtd) {
    const check = validateFcpxml(p.fcpxml, { dtd });
    if (!check.ok) throw new Error(`the probe FCPXML does not match the FCPXML 1.9 DTD:\n  ${check.errors.join('\n  ')}`);
  }
  fs.writeFileSync(p.info, JSON.stringify({ refDb, fps: PROBE.fps, made: new Date().toISOString() }, null, 2) + '\n');
  for (const f of [p.report, `${p.report}.part`, p.render]) fs.rmSync(f, { force: true });
  const body = fs.readFileSync(path.join(here, 'resolve', 'probe_music.lua'), 'utf8');
  const spec = { project: PROBE.project, fcpxml: p.fcpxml, timelineName: PROBE.timelineName, report: p.report, renderDir: path.dirname(p.render), renderName: PROBE.renderName, waitSec: 300 };
  fs.writeFileSync(p.taskFile, body.replace('local spec = SPEC', `local spec = ${luaValue(spec)}`));
  return { ...p, refDb };
}

const readKv = (text) => {
  const kv = {};
  for (const line of String(text).split('\n')) {
    const i = line.indexOf('=');
    if (i > 0 && !(line.slice(0, i) in kv)) kv[line.slice(0, i)] = line.slice(i + 1);
  }
  return kv;
};

/**
 * Measure the probe: the render named in the report, or `wav` (a hand export). Returns { ok, lines, result }. The result,
 * with the Resolve version from the report, is saved as result.json next to the probe.
 */
export function probeMeasure({ config, root = null, wav = null }) {
  if (isRecording(config, root)) return { ok: false, lines: [RECORDING] };
  const p = probePaths(config);
  const kv = fs.existsSync(p.report) ? readKv(fs.readFileSync(p.report, 'utf8')) : null;
  let file = wav;
  if (!file) {
    if (!kv) return { ok: false, lines: [`the probe has not run in Resolve yet (no report at ${p.report}).`, ...probeInstructions(p)] };
    if (kv.error) return { ok: false, lines: [`Resolve said: ${kv.error}`, `Open the project "${PROBE.project}" in Resolve and run Workspace > Scripts > yt_import again. If the probe no longer waits, run yt cut probe-music first.`] };
    if (!kv.render) return { ok: false, lines: [`Resolve imported the probe but did not render it${kv.render_error ? `: ${kv.render_error}` : ''}.`, ...HAND_EXPORT] };
    file = kv.render;
  }
  if (!fs.existsSync(file)) return { ok: false, lines: [`no render at ${file}.`, ...HAND_EXPORT] };
  let refDb = null;
  try { refDb = JSON.parse(fs.readFileSync(p.info, 'utf8')).refDb; } catch { /* measured from the tone below */ }
  if (!Number.isFinite(refDb)) {
    if (!fs.existsSync(p.tone)) return { ok: false, lines: ['the probe tone is missing: run yt cut probe-music first.'] };
    refDb = rmsBetween(p.tone, 1, 3);
  }
  const levels = measureProbe(file, refDb);
  const j = judgeProbe(levels);
  const version = kv?.version ?? 'unknown';
  const lines = [`measured: ${file}`];
  for (const form of PROBE.forms) {
    levels[form].forEach((got, i) => {
      const want = PROBE.steps[i].db;
      const ok = Math.abs(got - want) <= PROBE.toleranceDb;
      lines.push(`  ${form === 'db' ? 'dB clip    ' : 'linear clip'} step ${i + 1} (${want} dB): got ${got > -150 ? `${Number(got.toFixed(1))} dB` : 'silence'}  ${ok ? 'PASS' : 'FAIL'}`);
    });
  }
  const result = { pass: j.pass, valueForm: j.valueForm, resolveVersion: version, steps: j.steps, ramp: j.ramp, levels, file, measured: new Date().toISOString() };
  fs.mkdirSync(p.dir, { recursive: true });
  fs.writeFileSync(p.result, JSON.stringify(result, null, 2) + '\n');
  if (j.pass) {
    lines.push(`PASS: Resolve ${version} reads volume keyframes in the ${j.valueForm === 'db' ? 'dB' : 'linear'} form.`);
    if (j.ramp && !j.ramp.linearInDb) {
      lines.push(`But the fade is not straight in dB (its middle is ${j.ramp.gotDb} dB, the preview's is ${j.ramp.expectDb} dB), so fades and ducks would sound different in Resolve.`);
      lines.push(`Keep audio.music.resolveVolume "baked" until that is solved. Saved: ${p.result}`);
    } else {
      lines.push(`To use keyframes for music: set audio.music.resolveVolume to "keyframes" and audio.music.keyframeForm to "${j.valueForm}" in config/defaults.json,`);
      lines.push(`and write docs/decisions/0007-music-volume-in-resolve.md with this result and the Resolve version (${version}). Saved: ${p.result}`);
    }
  } else {
    lines.push(`FAIL: Resolve ${version} does not read the volume keyframes. Keep audio.music.resolveVolume "baked". Saved: ${p.result}`);
  }
  return { ok: j.pass, lines, result };
}

/** The command. args: what follows "yt cut probe-music". Returns the exit code. */
export function main(args, { config, root = null, dtd }) {
  const mi = args.indexOf('--measure');
  if (mi >= 0) {
    const wav = args[mi + 1] && !args[mi + 1].startsWith('-') ? path.resolve(args[mi + 1]) : null;
    const r = probeMeasure({ config, root, wav });
    for (const l of r.lines) console.log(l);
    return r.ok ? 0 : 1;
  }
  const made = writeProbe({ config, root, dtd });
  console.log(`yt cut probe-music: the music volume probe is ready in ${made.dir}`);
  for (const l of probeInstructions(made)) console.log(l);
  return 0;
}
