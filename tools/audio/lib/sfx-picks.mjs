// The owner's sound picks from the studio, and what `yt audio sfx apply` does with them.
//
// The picks file is <output>/audio/sfx-picks.json:
//   { cut: <absolute cut path>, stamp: <cutStampOf at studio start>, base: <cut.sfx as raw JSON>, proposed: ProposedCue[], updated: ISO }
//   ProposedCue = { at: timeline seconds, gain, pitch, file?: cue-folder name, id?: library entry, meme?: vault id (then file is the meme file) }
//
// apply shows the changes by timeline time. With write it copies the picked library sounds into the cue folder under safe
// names, appends their licence lines to SOURCES.md and replaces only `sfx` in cut.json. Every check runs before the first write.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { memeDir } from '../../meme/lib/vault.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { cutStampOf } from '../../roughcut/lib/stamp.mjs';
import { fmtTimeline, parseTime, timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { readSfx, sfxDir, sfxLibrary, sfxSources } from './sfx.mjs';
import { loadIndex } from './sfx-library.mjs';

export const picksPath = (config) => path.join(config.paths.output, 'audio', 'sfx-picks.json');

/** The saved picks, or null when there are none. A file that is not readable JSON throws. */
export function readPicks(config) {
  const f = picksPath(config);
  if (!fs.existsSync(f)) return null;
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch (e) {
    throw new Error(`could not read the picks file ${f}: ${e.message}`);
  }
}

/** Writes the picks atomically: a temp file, then a rename. */
export function writePicks(config, picks) {
  const f = picksPath(config);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.part`, `${JSON.stringify(picks, null, 2)}\n`);
  fs.renameSync(`${f}.part`, f);
}

const safe = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9.-]/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '');

/**
 * The cue-folder name of a library entry: <source>-<pack>-<file stem>[-take<N>]<ext>, lower case, only a-z 0-9 . and -,
 * at most 80 characters before the extension (a region is cut to .wav; N is entry.take, 1 when not known).
 * A name in `taken` (lower case) gets -2, -3 ... before the extension.
 */
export function promoteName(entry, taken = new Set()) {
  const ext = entry.region ? '.wav' : `.${safe(path.extname(entry.file).slice(1)) || 'wav'}`;
  const stem = path.basename(entry.file, path.extname(entry.file));
  const suffix = entry.region ? `-take${entry.take ?? 1}` : '';
  const body = safe([entry.source, entry.pack, stem].map(safe).filter(Boolean).join('-') || 'sound');
  const head = body.slice(0, Math.max(1, 80 - suffix.length)).replace(/[-.]+$/, '');
  const base = `${head}${suffix}`;
  let name = `${base}${ext}`;
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}${ext}`;
  return name;
}

/** Seconds as a cut list time, the form the docs use: m:ss with up to three decimals ("0:07.5"). */
export function fmtAt(sec) {
  const ms = Math.round(sec * 1000);
  const m = Math.floor(ms / 60000);
  const [whole, frac = ''] = ((ms - m * 60000) / 1000).toFixed(3).split('.');
  const dec = frac.replace(/0+$/, '');
  return `${m}:${whole.padStart(2, '0')}${dec ? `.${dec}` : ''}`;
}

const GAIN = -6;
const num = (v, d) => (typeof v === 'number' ? v : d);
const shown = (n) => String(Number(Number(n).toFixed(2)));
const timeOf = (at) => {
  try {
    return parseTime(at, 'at');
  } catch {
    return null;
  }
};
const when = (at) => {
  const t = timeOf(at);
  return t === null ? String(at) : fmtTimeline(t);
};

/**
 * The changes from the cut's cues (base, raw JSON) to the proposed ones, one line each in timeline time. Cues are matched by index in
 * base; extra proposed ones are added, base ones past the end of the proposal are removed. entryOf(id) names a library pick that has no file yet.
 */
export function diffPicks(base, proposed, { entryOf = () => null } = {}) {
  const lines = [];
  const nameOf = (c) => (c.file ?? (c.id ? (entryOf(c.id) ? promoteName(entryOf(c.id)) : c.id) : '?'));
  (proposed ?? []).forEach((p, i) => {
    const b = base?.[i];
    if (!b) return lines.push(`${fmtTimeline(p.at)} added: ${nameOf(p)}`);
    const from = nameOf(b);
    const to = nameOf(p);
    const parts = [];
    const bt = timeOf(b.at);
    if (bt === null || Math.abs(bt - p.at) > 0.05) parts.push(`moved from ${when(b.at)}`);
    if (from !== to) parts.push(`${from} to ${to}`);
    if (num(b.gain, GAIN) !== num(p.gain, GAIN)) parts.push(`gain ${shown(num(b.gain, GAIN))} to ${shown(num(p.gain, GAIN))} dB`);
    if (num(b.pitch, 0) !== num(p.pitch, 0)) parts.push(`pitch ${shown(num(b.pitch, 0))} to ${shown(num(p.pitch, 0))}`);
    if (!parts.length) return;
    const head = from !== to ? parts.filter((x) => x.includes(' to ') && !x.startsWith('gain') && !x.startsWith('pitch')) : [];
    const rest = parts.filter((x) => !head.includes(x));
    lines.push(`${fmtTimeline(p.at)} ${head.length ? [...head, ...rest].join(', ') : `${to}: ${rest.join(', ')}`}`);
  });
  for (const b of (base ?? []).slice((proposed ?? []).length)) lines.push(`${when(b.at)} removed: ${nameOf(b)}`);
  return lines;
}

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const inGit = (dir) => {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return true;
    if (path.dirname(d) === d) return false;
  }
};

/** SOURCES.md text with `lines` added at the end of the "In the library" list. */
export function addSourceLines(text, lines) {
  const all = text.split('\n');
  const h = all.findIndex((l) => /^##\s+in the library\s*$/i.test(l.trim()));
  if (h < 0) throw new Error('SOURCES.md has no "## In the library" section to add the new sounds to');
  let end = all.findIndex((l, i) => i > h && /^##\s/.test(l));
  if (end < 0) end = all.length;
  let last = -1;
  for (let i = h + 1; i < end; i++) if (all[i].trim()) last = i;
  if (last >= 0) all.splice(last + 1, 0, ...lines);
  else all.splice(h + 1, 0, '', ...lines);
  return all.join('\n');
}

/**
 * Checks the picks against the cut and the library, then (write) puts them in place. Returns { lines, copies: [{ id, name, licence }] }
 * (copies: the sounds newly put in the cue folder). Throws a plain message, before anything is written, when:
 * the picks are for another cut file, the cut changed since the studio opened, a picked sound is gone from the library,
 * the result fails readSfx, or a name cannot be placed. Writes in order: copies, SOURCES.md, cut.json (a temp file, then a rename).
 */
export function applyPicks({ config, root, cutFile, raw, picks, index = loadIndex(sfxLibrary(config)), write = false, run = spawnSync, now = new Date() }) {
  if (path.resolve(picks.cut ?? '') !== path.resolve(cutFile)) throw new Error(`these picks are for ${picks.cut}`);
  if (cutStampOf({ raw, file: cutFile, root }) !== picks.stamp) throw new Error('the cut changed since the studio opened; open the studio again');
  if (!isDeepStrictEqual(picks.base ?? [], raw.sfx ?? [])) throw new Error('the sound cues in cut.json changed since the studio opened; open the studio again');
  if (!Array.isArray(picks.proposed)) throw new Error('the picks file has no list of proposed cues');
  let cut;
  try {
    cut = readCut(raw, { config });
  } catch (e) {
    throw new Error(`cut.json does not pass its own checks: ${e.message}`);
  }
  const starts = timelineStarts(cut);
  const totalSec = starts.length ? starts[starts.length - 1].end : 0;

  const library = sfxLibrary(config);
  const dir = sfxDir(config);
  const sourcesFile = sfxSources(config);
  const entries = new Map((index?.entries ?? []).map((e) => [e.id, e]));
  const siblings = (e) => (index?.entries ?? []).filter((x) => x.file === e.file && x.region).sort((a, b) => a.region.start - b.region.start);

  // which library entries are picked, in order of first use
  const picked = new Map();
  picks.proposed.forEach((p, i) => {
    if (!p || typeof p !== 'object' || typeof p.at !== 'number' || !Number.isFinite(p.at) || p.at < 0) throw new Error(`picked cue ${i + 1} has no valid timeline time (0 or more seconds)`);
    if ((p.file === undefined) === (p.id === undefined)) throw new Error(`picked cue ${i + 1} at ${fmtTimeline(p.at)} needs exactly one of file and id`);
    if (p.id === undefined || picked.has(p.id)) return;
    const e = entries.get(p.id);
    if (!e || !fs.existsSync(path.join(library, 'inbox', e.file))) throw new Error(`cue at ${fmtTimeline(p.at)} uses ${p.id}, which is no longer in the library`);
    picked.set(p.id, e);
  });

  // destination names: reuse a byte-identical file already in the cue folder, never overwrite another
  const present = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const srcLines = fs.existsSync(sourcesFile) ? fs.readFileSync(sourcesFile, 'utf8') : null;
  const listed = new Set();
  for (const l of (srcLines ?? '').split('\n')) {
    const m = /^-\s+([^|]+?)\s*(\||$)/.exec(l);
    if (m) listed.add(m[1].toLowerCase());
  }
  const taken = new Set([...present.map((f) => f.toLowerCase()), ...listed]);
  const planned = new Set();
  const plan = new Map(); // id -> { entry, name, copy, needsLine }
  for (const [id, e0] of picked) {
    const sib = e0.region ? siblings(e0) : [];
    const entry = e0.region ? { ...e0, take: Math.max(1, sib.findIndex((x) => x.id === e0.id) + 1) } : e0;
    const srcAbs = path.join(library, 'inbox', entry.file);
    const tried = new Set();
    let name = promoteName(entry, tried);
    let copy = true;
    let needsLine = true;
    while (taken.has(name)) {
      const exists = present.find((f) => f.toLowerCase() === name);
      if (exists && !entry.region && !planned.has(name) && sha(path.join(dir, exists)) === sha(srcAbs)) {
        name = exists;
        copy = false;
        needsLine = !listed.has(exists.toLowerCase());
        break;
      }
      tried.add(name);
      name = promoteName(entry, tried);
    }
    planned.add(name.toLowerCase());
    taken.add(name.toLowerCase());
    plan.set(id, { id, entry, name, copy, needsLine, srcAbs });
  }

  // the cues as they would be written
  const memeOk = config?.paths?.output ? memeDir(config) : null;
  const sfx = picks.proposed.map((p, i) => {
    const b = picks.base?.[i];
    const file = p.id !== undefined ? plan.get(p.id).name : p.file;
    const gain = num(p.gain, GAIN);
    const pitch = num(p.pitch, 0);
    // a cue left as it was stays as written, so a tidy-up never reformats the owner's list
    if (b && p.id === undefined && b.file === file && timeOf(b.at) !== null && Math.abs(timeOf(b.at) - p.at) < 0.0005 && num(b.gain, GAIN) === gain && num(b.pitch, 0) === pitch && b.meme === p.meme) return b;
    const cue = { at: fmtAt(p.at), file, gain };
    if (pitch) cue.pitch = pitch;
    if (p.meme !== undefined) cue.meme = p.meme;
    return cue;
  });
  const incoming = new Set([...plan.values()].map((x) => x.name));
  const problems = [];
  readSfx(sfx, { config, dir, has: (f) => incoming.has(f) || fs.existsSync(path.join(dir, f)), memeDir: memeOk, totalSec, problems });
  if (problems.length) throw new Error(`the picks do not make a valid sound list:\n  ${problems.join('\n  ')}`);
  const toCopy = [...plan.values()].filter((x) => x.copy);
  const toList = [...plan.values()].filter((x) => x.needsLine);
  if (write) {
    if (toCopy.length && inGit(dir)) throw new Error(`the cue folder ${dir} is inside a git repo; sound files never go there`);
    if (toList.length && srcLines === null) throw new Error(`no SOURCES.md at ${sourcesFile}`);
    if (toList.length) addSourceLines(srcLines, ['x']); // refuses a SOURCES.md with no section, before any copy
  }

  const resolved = picks.proposed.map((p) => (p.id !== undefined ? { ...p, file: plan.get(p.id).name } : p));
  const lines = diffPicks(picks.base ?? [], resolved);
  const copies = toCopy.map((x) => ({ id: x.id, name: x.name, licence: x.entry.licence }));
  if (!write) return { lines, copies };

  // writes: copies, then SOURCES.md, then cut.json
  const done = [];
  const stop = (name, why) => {
    throw new Error(`could not copy ${name}: ${why}${done.length ? `; already copied and left in ${dir}: ${done.join(', ')}` : ''}`);
  };
  if (copies.length) fs.mkdirSync(dir, { recursive: true });
  for (const x of toCopy) {
    const dest = path.join(dir, x.name);
    if (x.entry.region) {
      const part = path.join(dir, `.${x.name}.part.wav`);
      const r = run('ffmpeg', ['-v', 'error', '-y', '-i', x.srcAbs, '-ss', String(x.entry.region.start), '-to', String(x.entry.region.end), '-ar', '48000', part], { encoding: 'utf8' });
      if (r.error || r.status !== 0) {
        fs.rmSync(part, { force: true });
        stop(x.name, (r.stderr || String(r.error)).trim().split('\n').slice(-2).join(' '));
      }
      try {
        fs.linkSync(part, dest);
      } catch (e) {
        fs.rmSync(part, { force: true });
        stop(x.name, e.message);
      }
      fs.rmSync(part, { force: true });
    } else {
      try {
        fs.copyFileSync(x.srcAbs, dest, fs.constants.COPYFILE_EXCL);
      } catch (e) {
        if (e.code !== 'EEXIST') fs.rmSync(dest, { force: true });
        stop(x.name, e.message);
      }
    }
    done.push(x.name);
  }
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const clean = (s) => String(s ?? '').replace(/[|\r\n]+/g, ' ').trim();
  try {
    if (toList.length) {
      const add = toList.map((x) => `- ${x.name} | ${clean(x.entry.pageUrl || x.entry.licenceUrl)} | ${clean(x.entry.licence)} | ${date}`);
      fs.writeFileSync(`${sourcesFile}.part`, addSourceLines(srcLines, add));
      fs.renameSync(`${sourcesFile}.part`, sourcesFile);
    }
    fs.writeFileSync(`${cutFile}.part`, `${JSON.stringify({ ...raw, sfx }, null, 2)}\n`);
    fs.renameSync(`${cutFile}.part`, cutFile);
  } catch (e) {
    throw new Error(`${e.message}${done.length ? `; already copied and left in ${dir}: ${done.join(', ')}` : ''}`);
  }
  return { lines, copies };
}
