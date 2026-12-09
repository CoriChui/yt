// yt cast demo <script.json> [--out <dir>] [--redact] [--terms <file>]... [--video [--speed N]] [--force]
//
// Records a terminal shot later, as a labelled demo: the script's steps (type, run, scroll, print, pause) are
// played into an asciicast at the script's window size, named <name>-YYYY-MM-DD.cast, in the video's output
// folder (never a raw folder). Beside it goes <file>.demo.json: this is a demo recorded on that date, so the
// voice says "how it works" and never presents it as the original moment. The cast is checked the way
// yt cast redact --check does. A find stops the run and writes nothing, unless --redact draws the finds over
// first (the unredacted text never reaches the disk). --video renders it with yt cast video.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs';
import { inRawFolder, lengthOf, writeCastFile } from './lib/cast.mjs';
import { buildDemo, demoFileName, localDate } from './lib/demo.mjs';
import { mask, recheck, redactCast, scanCast, videoMatchers } from './lib/redact.mjs';
import { redactMain, SIDECAR, sidecarName, when } from './redact.mjs';

export const DEMO_USAGE = 'usage: yt cast demo <script.json> [--out <dir>] [--redact] [--terms <file>]... [--video [--speed N]] [--force]';
const here = path.dirname(fileURLToPath(import.meta.url));

export const demoNote = (date, script) => `A demo recorded on ${date} from ${script}, not the original moment. The voice presents it as how the tool works, never as when it happened.`;

export function demoMain(argv) {
  const args = [...argv];
  const fail = (msg, code = 1) => {
    console.error(`yt cast demo: ${msg}`);
    return code;
  };
  const termFiles = [];
  let outArg;
  let speed;
  let redact = false;
  let video = false;
  let force = false;
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--out' || a === '--terms' || a === '--speed') {
      const v = args[++i];
      if (v === undefined) return fail(`${a} needs a value\n${DEMO_USAGE}`, 2);
      if (a === '--terms') termFiles.push(v);
      else if (a === '--speed') speed = v;
      else outArg = v;
    } else if (a === '--redact') redact = true;
    else if (a === '--video') video = true;
    else if (a === '--force') force = true;
    else if (a.startsWith('-')) return fail(`unknown option ${a}\n${DEMO_USAGE}`, 2);
    else rest.push(a);
  }
  if (rest.length !== 1) return fail(DEMO_USAGE, 2);
  if (speed !== undefined && !video) return fail('--speed goes with --video', 2);

  let root = null;
  try {
    root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
  } catch {}
  const { config } = loadConfigOrExit(root, 'yt cast demo');
  const scriptFile = path.resolve(rest[0]);
  if (!fs.existsSync(scriptFile)) return fail(`no script at ${scriptFile}`);
  for (const f of termFiles) if (!fs.existsSync(f)) return fail(`no terms file at ${path.resolve(f)}`);
  let script;
  try {
    script = JSON.parse(fs.readFileSync(scriptFile, 'utf8'));
  } catch (e) {
    return fail(`${scriptFile} is not JSON: ${e.message}`, 2);
  }
  const dir = outArg ? path.resolve(outArg) : root && config.paths.output ? path.join(config.paths.output, 'casts') : null;
  if (!dir) return fail('not in a video folder: say where the demo goes with --out <dir>', 2);
  if (inRawFolder(root, config.paths.raw, dir)) return fail(`${dir} is in a raw folder (${(config.paths.raw ?? []).join(', ')}): demos are never written next to raw recordings. Pick another --out.`);

  const date = localDate(new Date());
  let file;
  let cast;
  try {
    const name = script.name ?? path.basename(scriptFile).replace(/\.[^.]+$/, '');
    file = path.join(dir, demoFileName(name, date));
    const home = script.cwd ? path.resolve(path.dirname(scriptFile), script.cwd.replace(/^~(?=\/|$)/, os.homedir())) : path.dirname(scriptFile);
    cast = buildDemo(script, { cwd: home });
  } catch (e) {
    return fail(e.message, 2);
  }
  if (fs.existsSync(file) && !force) return fail(`${file} is already there: this demo was recorded today. Pass --force to record it again.`);

  // the same check as yt cast redact --check, before anything is written
  const { matchers, files } = videoMatchers({ root, termFiles });
  const found = scanCast(cast, matchers).filter((f) => f.where === 'output');
  let redacted = false;
  if (found.length) {
    if (!redact) {
      const list = found.slice(0, 5).map((f) => `  ${when(cast.header, f.t)}  ${mask(f.text)}  ${f.kind}`);
      if (found.length > 5) list.push(`  and ${found.length - 5} more`);
      console.error(list.join('\n'));
      return fail(`${found.length} private match${found.length === 1 ? '' : 'es'} in the demo's output; nothing was written. Change the script, or pass --redact to draw them over.`);
    }
    const { cast: clean, count } = redactCast(cast, matchers, { theme: config.cast?.theme });
    const left = recheck(clean, matchers);
    if (left.length) {
      for (const l of left) console.error(`STILL VISIBLE: ${l}`);
      return fail(`${left.length} still readable after drawing over; nothing was written`);
    }
    cast = clean;
    redacted = count;
  }

  fs.mkdirSync(dir, { recursive: true });
  writeCastFile(file, cast);
  const side = { demo: true, recordedOn: date, script: path.basename(scriptFile), note: demoNote(date, path.basename(scriptFile)), ...(redacted ? { redacted: true } : {}) };
  fs.writeFileSync(`${file}.demo.json`, JSON.stringify(side, null, 2) + '\n');
  if (redacted) fs.writeFileSync(file + SIDECAR, JSON.stringify({ termFiles: files.map((f) => sidecarName(f, root)) }, null, 2) + '\n');
  console.log(`yt cast demo: ${file}\n  demo recorded on ${date}, ${lengthOf(cast).toFixed(1)} s${redacted ? `, ${redacted} drawn over` : ''}. Say "how it works" in the voice, not the original moment.`);

  // the file on disk gets the same check a person would run
  const code = redactMain([file, '--check', ...termFiles.flatMap((t) => ['--terms', t])]);
  if (code !== 0) return fail(`yt cast redact --check found private text in ${file}; do not use it`);
  if (!video) return 0;
  const r = spawnSync(process.execPath, [path.join(here, 'cast.mjs'), 'video', file, ...(speed ? ['--speed', speed] : []), ...termFiles.flatMap((t) => ['--terms', t]), ...(root ? [] : ['--out', file.replace(/\.cast$/, '.mp4')])], { stdio: 'inherit' });
  return r.status ?? 1;
}
