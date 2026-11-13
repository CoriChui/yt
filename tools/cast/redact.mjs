// yt cast redact <in.cast> [--terms <file>]... [-o out.cast] [--check]
//
// Draws over private text in a cast (lib/redact.mjs) and writes <name>.redacted.cast, plus
// <name>.redacted.cast.terms.json naming the terms files used (paths only, never the words), so yt cast video
// checks the copy with the same words. The input is never written over. In a video folder the default would
// land in casts/, a raw folder, so it goes to the video's output folder instead. --check only reports. Either
// way the exit code is 1 while anything private is readable.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs';
import { inRawFolder, readCastFile, realish, writeCastFile } from './lib/cast.mjs';
import { mask, recheck, redactCast, scanCastInfo, videoMatchers } from './lib/redact.mjs';

export const REDACT_USAGE = 'usage: yt cast redact <in.cast> [--terms <file>] [-o out.cast] [--check]';
export const SIDECAR = '.terms.json';

/** "12.3 s (10:42:05)": seconds into the cast and the wall-clock time, as yt cast video --from takes them. */
export function when(header, t) {
  const wall = Number.isFinite(header?.timestamp) ? ` (${new Date((header.timestamp + t) * 1000).toLocaleTimeString('en-GB')})` : '';
  return `${t.toFixed(1)} s${wall}`;
}

/** The terms files a redacted copy was made with, from its sidecar; [] when there is none. Missing files are named in `missing`. */
export function sidecarTerms(cast) {
  const side = cast + SIDECAR;
  if (!fs.existsSync(side)) return { files: [], missing: [] };
  const listed = JSON.parse(fs.readFileSync(side, 'utf8')).termFiles ?? [];
  return { files: listed.filter((f) => fs.existsSync(f)), missing: listed.filter((f) => !fs.existsSync(f)) };
}

/** Same file on disk: one inode, whatever the spelling (case, symlinks, hard links). */
function sameFile(a, b) {
  try {
    const x = fs.statSync(a);
    const y = fs.statSync(b);
    return x.dev === y.dev && x.ino === y.ino;
  } catch {
    return false;
  }
}

/** A warning when the video's redact-terms.txt would be committed: it holds the private words. */
function termsIgnoreWarning(root) {
  if (!root || !fs.existsSync(path.join(root, 'redact-terms.txt'))) return null;
  const r = spawnSync('git', ['-C', root, 'check-ignore', '-q', 'redact-terms.txt'], { encoding: 'utf8' });
  return r.status === 1 ? 'warning: redact-terms.txt is not ignored by git; add it to .gitignore so the private words are never committed' : null;
}

export function redactMain(argv) {
  const args = [...argv];
  const fail = (msg, code = 1) => {
    console.error(`yt cast redact: ${msg}`);
    return code;
  };
  const termFiles = [];
  let outArg;
  let check = false;
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--terms' || a === '-o' || a === '--out') {
      const v = args[++i];
      if (v === undefined) return fail(`${a} needs a file\n${REDACT_USAGE}`, 2);
      if (a === '--terms') termFiles.push(v);
      else outArg = v;
    } else if (a === '--check') check = true;
    else if (a.startsWith('-')) return fail(`unknown option ${a}\n${REDACT_USAGE}`, 2);
    else rest.push(a);
  }
  if (rest.length !== 1) return fail(REDACT_USAGE, 2);

  let root = null;
  try {
    root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
  } catch {}
  const { config, errors } = loadConfig(root);
  if (errors.length) return fail(errors.join('\n'));
  const input = path.resolve(rest[0]);
  if (!fs.existsSync(input)) return fail(`no cast at ${input}`);
  for (const f of termFiles) if (!fs.existsSync(f)) return fail(`no terms file at ${path.resolve(f)}`);
  const warning = termsIgnoreWarning(root);
  if (warning) console.error(`yt cast redact: ${warning}`);
  let cast;
  try {
    cast = readCastFile(input);
  } catch (e) {
    return fail(`${input} is not a cast this tool reads: ${e.message}`);
  }
  // redacting a redacted copy again keeps the words it was made with
  const side = sidecarTerms(input);
  const { matchers, files } = videoMatchers({ root, termFiles: [...termFiles, ...side.files] });
  const termsNote = files.length ? `terms from ${files.map((f) => path.basename(f)).join(', ')} and the built-ins` : 'built-in patterns only (no terms file)';

  if (check) {
    const { found, titles } = scanCastInfo(cast, matchers);
    for (const f of found) console.log(`  ${when(cast.header, f.t)}  ${mask(f.text)}  ${f.kind}${f.where === 'output' ? '' : ` (${f.where})`}`);
    console.log(`yt cast redact --check: ${found.length} found, ${termsNote}${titles ? `; ${titles} title sequence${titles === 1 ? '' : 's'}, which redact and yt cast video drop` : ''}`);
    return found.length ? 1 : 0;
  }

  const name = `${path.basename(input).replace(/\.cast$/i, '')}.redacted.cast`;
  let out = path.resolve(outArg ?? path.join(path.dirname(input), name));
  let note = '';
  if (out === input || sameFile(out, input) || realish(out) === realish(input)) return fail(`${out} is the input; the input is never written over. Pick another -o.`);
  if (inRawFolder(root, config.paths.raw, out)) {
    if (outArg) return fail(`${out} is in a raw folder (${(config.paths.raw ?? []).join(', ')}): raw recordings and casts are never written over or added to. Pick another -o.`);
    if (!config.paths.output) return fail('the video has no output folder (paths.output, or a slug in video.json); pass -o');
    out = path.join(config.paths.output, 'casts', name);
    note = `  ${path.relative(root, path.dirname(input)) || '.'}/ is a raw folder, so the redacted cast went to the video's output folder`;
  }
  const { cast: clean, count, dropped } = redactCast(cast, matchers, { theme: config.cast?.theme });
  cast = null;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  writeCastFile(out, clean);
  fs.writeFileSync(out + SIDECAR, JSON.stringify({ termFiles: files }, null, 2) + '\n');
  console.log(`yt cast redact: ${out}\n  ${count} drawn over, ${dropped} private sequence${dropped === 1 ? '' : 's'} dropped or blanked, ${termsNote}`);
  if (note) console.log(note);
  const left = recheck(clean, matchers);
  for (const l of left) console.log(`STILL VISIBLE: ${l}`);
  if (left.length) return fail(`${left.length} still readable in ${out}; do not use it until that is fixed`);
  return 0;
}
